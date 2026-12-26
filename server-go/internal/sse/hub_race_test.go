package sse

import (
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
)

// flushRecorder is a ResponseWriter that also counts flushes, so the client
// under test behaves like the real one (write then flush).
type flushRecorder struct {
	*httptest.ResponseRecorder
	flushes int
}

func (f *flushRecorder) Flush() { f.flushes++ }

// Issue #393: the heartbeat wrote straight to the ResponseWriter from the
// handler's goroutine while broadcasts wrote to the same writer from others.
// The Hub's mutex protects the client set, not the writer, and Broadcast
// releases it before writing precisely so a slow client cannot block the rest.
//
// Run with -race: before the fix this reports a write/write data race on the
// recorder's buffer. The existing hub tests never caught it because their
// doubles are in-memory structs with their own locking, and nothing in them
// pings.
func TestHTTPClientConcurrentWritesAndPings(t *testing.T) {
	rec := &flushRecorder{ResponseRecorder: httptest.NewRecorder()}
	var w http.ResponseWriter = rec
	client := NewHTTPClient(w, rec)

	hub := NewHub(10)
	hub.Add(client)

	var wg sync.WaitGroup
	// Broadcasters, as the API handlers do after each mutation.
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 50; j++ {
				hub.Broadcast("tasks")
			}
		}()
	}
	// The stream's own heartbeat, from the handler's goroutine.
	wg.Add(1)
	go func() {
		defer wg.Done()
		for j := 0; j < 50; j++ {
			if err := client.Ping(); err != nil {
				return
			}
		}
	}()
	// Hello and Resync write through the same writer too.
	wg.Add(1)
	go func() {
		defer wg.Done()
		for j := 0; j < 50; j++ {
			hub.Hello(client)
		}
	}()
	wg.Wait()

	if rec.Body.Len() == 0 {
		t.Fatal("nothing was written")
	}
}

// Once the handler has returned its ResponseWriter must not be touched again,
// so a broadcast that still holds a reference is refused rather than writing
// into a dead writer.
func TestClosedClientRefusesWrites(t *testing.T) {
	rec := &flushRecorder{ResponseRecorder: httptest.NewRecorder()}
	client := NewHTTPClient(rec, rec)

	if err := client.WriteEvent("1", "task.changed", "{}"); err != nil {
		t.Fatalf("write before Close: %v", err)
	}
	before := rec.Body.Len()

	client.Close()

	if err := client.WriteEvent("2", "task.changed", "{}"); err != ErrClosed {
		t.Errorf("WriteEvent after Close = %v, want ErrClosed", err)
	}
	if err := client.Ping(); err != ErrClosed {
		t.Errorf("Ping after Close = %v, want ErrClosed", err)
	}
	if rec.Body.Len() != before {
		t.Errorf("a closed client wrote %d more bytes", rec.Body.Len()-before)
	}
	// Close is also what Broadcast uses to drop the client, so the error must
	// be reported rather than swallowed.
	hub := NewHub(10)
	hub.Add(client)
	hub.Broadcast("tasks")
	if hub.Size() != 0 {
		t.Errorf("a closed client must be dropped from the hub, size = %d", hub.Size())
	}
}

// Shutdown releases the stream handlers waiting on Done, which is what lets
// http.Server.Shutdown return instead of waiting out its grace period.
func TestShutdownClosesDoneAndIsIdempotent(t *testing.T) {
	hub := NewHub(10)
	select {
	case <-hub.Done():
		t.Fatal("Done must not be closed before Shutdown")
	default:
	}

	hub.Shutdown()
	select {
	case <-hub.Done():
	default:
		t.Fatal("Shutdown must close Done")
	}

	// systemd restarts and the signal handler can both get here.
	hub.Shutdown()
}
