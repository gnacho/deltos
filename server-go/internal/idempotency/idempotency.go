// Package idempotency ports server/src/idempotency.ts: a POST-only middleware
// that replays a cached response when the Idempotency-Key header repeats
// within 24h, otherwise runs the handler and caches 2xx JSON responses.
package idempotency

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"net/http"
	"time"

	"github.com/gnacho/deltos/server-go/internal/auth"
	"github.com/gnacho/deltos/server-go/internal/db"
	errs "github.com/gnacho/deltos/server-go/internal/errors"
	"github.com/gnacho/deltos/server-go/internal/logger"
)

var log = logger.L().Child(map[string]any{"component": "idempotency"})

const ttlMs = int64(24 * 60 * 60 * 1000)

// inFlightTTLMs bounds how long a key may stay reserved without an answer. A
// handler that panics, or a process killed mid-request, would otherwise keep
// the key blocked for the full 24h; in this app a request running for over a
// minute already means something went wrong.
const inFlightTTLMs = int64(60 * 1000)

// Outcome of reserving a key.
type reserva int

const (
	fallo     reserva = iota // could not be determined: serve without the guarantee
	reservado                // this request owns the key and must run the handler
	enVuelo                  // another request holds the key and has not answered yet
	repetida                 // the key already has a cached response to replay
)

// reserve claims the key atomically, in one statement, before the handler runs.
func reserve(d *db.DB, key, userID string, now int64) reserva {
	res, err := d.Exec(
		"INSERT OR IGNORE INTO idempotency_keys (key, user_id, status, response_body, created_at) VALUES (?, ?, 0, NULL, ?)",
		key, userID, now)
	if err != nil {
		log.Error("idempotency_reserve_failed", "key", truncate(key), "error", err.Error())
		return fallo
	}
	if n, err := res.RowsAffected(); err == nil && n > 0 {
		return reservado
	}

	// Taken: either answered already, still running, or left behind.
	var status int
	var createdAt int64
	if err := d.QueryRow(
		"SELECT status, created_at FROM idempotency_keys WHERE key = ? AND user_id = ?",
		key, userID).Scan(&status, &createdAt); err != nil {
		return fallo
	}
	caducada := now-createdAt >= ttlMs || (status == 0 && now-createdAt >= inFlightTTLMs)
	if caducada {
		// Taking over an expired row is itself a race, so it goes through a
		// compare-and-set on created_at: of several retries only one wins.
		res, err := d.Exec(
			"UPDATE idempotency_keys SET status = 0, response_body = NULL, created_at = ? WHERE key = ? AND user_id = ? AND created_at = ?",
			now, key, userID, createdAt)
		if err != nil {
			return fallo
		}
		if n, err := res.RowsAffected(); err == nil && n > 0 {
			return reservado
		}
		return enVuelo
	}
	if status == 0 {
		return enVuelo
	}
	return repetida
}

// Middleware builds the idempotency middleware. It is applied to the /api
// group after the mutation rate limit.
func Middleware() func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPost {
				next.ServeHTTP(w, r)
				return
			}
			key := r.Header.Get("Idempotency-Key")
			if key == "" {
				next.ServeHTTP(w, r)
				return
			}
			user := auth.UserFrom(r)
			if user == nil {
				next.ServeHTTP(w, r)
				return
			}
			d := auth.DBFrom(r)
			if d == nil {
				next.ServeHTTP(w, r)
				return
			}

			now := time.Now().UnixMilli()

			// The key is reserved BEFORE running the handler, in a single
			// atomic statement. It used to be a SELECT here and an INSERT
			// after the handler, with nothing in between: two concurrent
			// retries both missed the SELECT, both ran the handler and the
			// second INSERT failed on the primary key, silently, so the
			// resource was created twice despite the same key (issue #397).
			// SetMaxOpenConns(1) does not help, because it serialises
			// statements, not requests: the whole handler sits between the
			// two.
			switch reserve(d, key, user.ID, now) {
			case reservado:
				// This request owns the key.
			case enVuelo:
				log.Info("idempotency_in_flight", "key", truncate(key))
				errs.Write(w, errs.New(http.StatusConflict, errs.IdempotencyInFlight))
				return
			case repetida:
				var status int
				var body sql.NullString
				if err := d.QueryRow(
					"SELECT status, response_body FROM idempotency_keys WHERE key = ? AND user_id = ?",
					key, user.ID).Scan(&status, &body); err != nil {
					// Purged between the two statements: nothing to replay.
					next.ServeHTTP(w, r)
					return
				}
				log.Info("idempotency_hit", "key", truncate(key))
				replay(w, status, body.String)
				return
			default:
				// The reservation itself failed: the request is served
				// without the guarantee rather than rejected, which is the
				// behaviour before this middleware existed.
				next.ServeHTTP(w, r)
				return
			}

			rec := &captureWriter{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(rec, r)

			if rec.status >= 200 && rec.status < 300 {
				bodyStr := rec.body.String()
				if !json.Valid(rec.body.Bytes()) {
					bodyStr = "null"
				}
				if _, err := d.Exec(
					"UPDATE idempotency_keys SET status = ?, response_body = ?, created_at = ? WHERE key = ? AND user_id = ?",
					rec.status, bodyStr, time.Now().UnixMilli(), key, user.ID); err != nil {
					log.Error("idempotency_store_failed", "key", truncate(key), "error", err.Error())
				}
			} else {
				// A failed response is not cached and must not keep the key
				// reserved: the client is entitled to retry it.
				_, _ = d.Exec("DELETE FROM idempotency_keys WHERE key = ? AND user_id = ? AND status = 0", key, user.ID)
			}

			// best-effort purge of expired rows
			_, _ = d.Exec("DELETE FROM idempotency_keys WHERE created_at < ?", now-ttlMs)
		})
	}
}

func truncate(key string) string {
	if len(key) > 12 {
		return key[:12]
	}
	return key
}

func replay(w http.ResponseWriter, status int, body string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(body))
}

// captureWriter records the status and body written by the wrapped handler.
type captureWriter struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (c *captureWriter) WriteHeader(code int) {
	c.status = code
	c.ResponseWriter.WriteHeader(code)
}

func (c *captureWriter) Write(p []byte) (int, error) {
	c.body.Write(p)
	return c.ResponseWriter.Write(p)
}
