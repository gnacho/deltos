// Package sse ports server/src/sse.ts: a Server-Sent Events hub with named
// events <domain>.changed, a strictly monotonic in-memory event id, hello on
// connect, sync.resync when the Last-Event-ID is behind, broadcast to all
// clients and a shutdown event.
package sse

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"sync"
)

// domainSingular maps an entity (plural) to its domain name for the event
// name; entities without an entry use themselves (e.g. gamification).
var domainSingular = map[string]string{
	"users":       "user",
	"projects":    "project",
	"tasks":       "task",
	"labels":      "label",
	"comments":    "comment",
	"attachments": "attachment",
	"settings":    "settings",
	"decisions":   "decision",
	"expenses":    "expense",
}

// EventName returns the named event for an entity: "<domain>.changed".
func EventName(entity string) string {
	if d, ok := domainSingular[entity]; ok {
		return d + ".changed"
	}
	return entity + ".changed"
}

// Client writes a single SSE event. Implemented by HTTPClient and by test
// doubles.
type Client interface {
	WriteEvent(id, event, data string) error
}

// Hub is the SSE broadcaster. Concurrency-safe.
type Hub struct {
	mu         sync.Mutex
	clients    map[Client]struct{}
	seq        int64
	maxClients int
	slots      map[bool]int // open streams, keyed by demo or not
	done       chan struct{}
	closed     bool
}

// NewHub builds a hub with the given client cap, applied separately to real
// and demo sessions.
func NewHub(maxClients int) *Hub {
	return &Hub{clients: make(map[Client]struct{}), maxClients: maxClients, slots: make(map[bool]int), done: make(chan struct{})}
}

// Done is closed by Shutdown. Stream handlers select on it so they return
// instead of blocking until their request context is cancelled, which
// http.Server.Shutdown does not do: it waits for active handlers, so an open
// stream otherwise holds the shutdown for the whole grace period (#393).
func (h *Hub) Done() <-chan struct{} { return h.done }

// Acquire reserves a stream slot, or returns false when that quota is full.
// Demo sessions have their own, so they never take the slots of real users.
func (h *Hub) Acquire(demo bool) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.slots[demo] >= h.maxClients {
		return false
	}
	h.slots[demo]++
	return true
}

// Release gives back a slot taken with Acquire.
func (h *Hub) Release(demo bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.slots[demo]--
}

// Size returns the number of connected clients.
func (h *Hub) Size() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.clients)
}

// Seq returns the current event sequence.
func (h *Hub) Seq() int64 {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.seq
}

// Add registers a client.
func (h *Hub) Add(c Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.clients[c] = struct{}{}
}

// Remove unregisters a client (safe if already gone).
func (h *Hub) Remove(c Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.clients, c)
}

// Hello sends the initial greeting (also carries an id).
func (h *Hub) Hello(c Client) {
	h.mu.Lock()
	h.seq++
	id := strconv.FormatInt(h.seq, 10)
	h.mu.Unlock()
	_ = c.WriteEvent(id, "hello", `{"ok":true}`)
}

// Resync sends one sync.resync when the client missed events (lastEventID is
// older than the current sequence).
func (h *Hub) Resync(c Client, lastEventID string) {
	last, err := strconv.ParseInt(lastEventID, 10, 64)
	h.mu.Lock()
	if err != nil || last >= h.seq {
		h.mu.Unlock()
		return
	}
	h.seq++
	id := strconv.FormatInt(h.seq, 10)
	h.mu.Unlock()
	_ = c.WriteEvent(id, "sync.resync", `{"type":"changed","entity":"*"}`)
}

// Broadcast notifies every client that an entity changed, dropping clients
// whose write fails.
func (h *Hub) Broadcast(entity string) {
	event := EventName(entity)
	payload, _ := json.Marshal(struct {
		Type   string `json:"type"`
		Entity string `json:"entity"`
	}{Type: "changed", Entity: entity})
	data := string(payload)
	h.mu.Lock()
	h.seq++
	id := strconv.FormatInt(h.seq, 10)
	clients := make([]Client, 0, len(h.clients))
	for c := range h.clients {
		clients = append(clients, c)
	}
	h.mu.Unlock()
	for _, c := range clients {
		if c.WriteEvent(id, event, data) != nil {
			h.Remove(c)
		}
	}
}

// Shutdown notifies every client, clears the set and releases the stream
// handlers waiting on Done. Safe to call more than once.
func (h *Hub) Shutdown() {
	h.mu.Lock()
	clients := make([]Client, 0, len(h.clients))
	for c := range h.clients {
		clients = append(clients, c)
	}
	h.clients = make(map[Client]struct{})
	alreadyClosed := h.closed
	h.closed = true
	h.mu.Unlock()
	// The event goes out before the handlers are released, so a browser that
	// cares hears about it rather than just seeing the socket drop.
	for _, c := range clients {
		_ = c.WriteEvent("", "shutdown", "{}")
	}
	if !alreadyClosed {
		close(h.done)
	}
}

// WriteEvent formats a single SSE event (id, event, data) to w.
func WriteEvent(w interface{ Write([]byte) (int, error) }, id, event, data string) error {
	b := make([]byte, 0, len(id)+len(event)+len(data)+16)
	if id != "" {
		b = append(b, "id: "+id+"\n"...)
	}
	if event != "" {
		b = append(b, "event: "+event+"\n"...)
	}
	b = append(b, "data: "+data+"\n\n"...)
	_, err := w.Write(b)
	return err
}

// ErrClosed is returned when the stream's handler has already returned, so its
// ResponseWriter must not be touched again.
var ErrClosed = errors.New("sse: client closed")

// HTTPClient adapts an http.ResponseWriter + Flusher into a Client.
//
// The mutex is not redundant with the Hub's: the Hub's lock protects the client
// SET, and Broadcast deliberately releases it before writing, so several
// goroutines can reach the same ResponseWriter at once. Add the stream's own
// heartbeat and there were three unsynchronised writers per connection, which
// is a data race on the writer's internal buffer (issue #393).
type HTTPClient struct {
	mu     sync.Mutex
	w      http.ResponseWriter
	f      http.Flusher
	closed bool
}

// NewHTTPClient builds a client that flushes after each event.
func NewHTTPClient(w http.ResponseWriter, f http.Flusher) *HTTPClient {
	return &HTTPClient{w: w, f: f}
}

// WriteEvent writes and flushes one event.
func (c *HTTPClient) WriteEvent(id, event, data string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return ErrClosed
	}
	if err := WriteEvent(c.w, id, event, data); err != nil {
		return err
	}
	c.f.Flush()
	return nil
}

// Ping writes the keep-alive comment. It goes through the same lock as the
// events, which is the whole point: the heartbeat used to write straight to the
// ResponseWriter from the handler's goroutine while a broadcast was writing to
// it from another.
func (c *HTTPClient) Ping() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return ErrClosed
	}
	if _, err := io.WriteString(c.w, ": ping\n\n"); err != nil {
		return err
	}
	c.f.Flush()
	return nil
}

// Close marks the client dead. Called by the handler as it returns, so a
// broadcast that is already holding the lock finishes first and any later one
// is refused instead of writing to a ResponseWriter that is no longer valid.
func (c *HTTPClient) Close() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.closed = true
}
