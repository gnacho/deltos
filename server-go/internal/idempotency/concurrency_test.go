package idempotency

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gnacho/deltos/server-go/internal/auth"
)

func post(res *auth.Resolved, key string) *http.Request {
	r := httptest.NewRequest(http.MethodPost, "/api/tasks", strings.NewReader(`{}`))
	r.Header.Set("Idempotency-Key", key)
	return auth.WithUser(r, res)
}

// Issue #397: the middleware did a SELECT here and an INSERT after the handler,
// with the whole handler in between and nothing reserving the key. Two
// concurrent retries both missed, both ran the handler, and the second INSERT
// failed on the primary key in silence: the resource was created twice despite
// carrying the same Idempotency-Key.
func TestConcurrentRetriesRunTheHandlerOnce(t *testing.T) {
	_, _, res := setup(t)

	dentro := make(chan struct{})
	soltar := make(chan struct{})
	var ejecuciones atomic.Int32
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if ejecuciones.Add(1) == 1 {
			// The first request stays inside the handler, which is exactly
			// where the second used to slip through.
			close(dentro)
			<-soltar
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"id":"nueva"}`)
	})
	mw := Middleware()(h)

	rec1 := httptest.NewRecorder()
	hecho := make(chan struct{})
	go func() {
		defer close(hecho)
		mw.ServeHTTP(rec1, post(res, "k-race"))
	}()

	select {
	case <-dentro:
	case <-time.After(5 * time.Second):
		t.Fatal("the first request never reached the handler")
	}

	rec2 := httptest.NewRecorder()
	mw.ServeHTTP(rec2, post(res, "k-race"))

	close(soltar)
	<-hecho

	if n := ejecuciones.Load(); n != 1 {
		t.Fatalf("the handler ran %d times, want 1: the key must only be spent once", n)
	}
	if rec1.Code != http.StatusCreated {
		t.Errorf("first request = %d, want 201", rec1.Code)
	}
	if rec2.Code != http.StatusConflict {
		t.Fatalf("second request = %d, want 409 while the first is in flight", rec2.Code)
	}
	if !strings.Contains(rec2.Body.String(), "IDEMPOTENCY_IN_FLIGHT") {
		t.Errorf("409 body = %q, want the IDEMPOTENCY_IN_FLIGHT code", rec2.Body.String())
	}
}

// A reservation left behind by a crash must not block the key for the whole
// 24h TTL: past the in-flight window it is taken over and the handler runs.
func TestAbandonedReservationIsTakenOver(t *testing.T) {
	d, _, res := setup(t)

	viejo := time.Now().UnixMilli() - inFlightTTLMs - 1000
	if _, err := d.Exec(
		"INSERT INTO idempotency_keys (key, user_id, status, response_body, created_at) VALUES ('k-zombi','u1',0,NULL,?)",
		viejo); err != nil {
		t.Fatal(err)
	}

	ejecutado := false
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ejecutado = true
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"id":"otra"}`)
	})
	rec := httptest.NewRecorder()
	Middleware()(h).ServeHTTP(rec, post(res, "k-zombi"))

	if !ejecutado || rec.Code != http.StatusCreated {
		t.Fatalf("abandoned reservation: ran=%v code=%d, want the handler to run", ejecutado, rec.Code)
	}
	var status int
	if err := d.QueryRow("SELECT status FROM idempotency_keys WHERE key = 'k-zombi' AND user_id = 'u1'").Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != 201 {
		t.Errorf("stored status = %d, want 201", status)
	}
}

// A failed response is not cached, and must not leave the key reserved either:
// retrying after a 500 is legitimate and has to reach the handler.
func TestFailedResponseFreesTheKey(t *testing.T) {
	d, _, res := setup(t)

	intentos := 0
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		intentos++
		if intentos == 1 {
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = io.WriteString(w, `{"error":{"code":"INTERNAL_ERROR"}}`)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"id":"al-segundo"}`)
	})
	mw := Middleware()(h)

	rec1 := httptest.NewRecorder()
	mw.ServeHTTP(rec1, post(res, "k-falla"))
	if rec1.Code != http.StatusInternalServerError {
		t.Fatalf("first attempt = %d, want 500", rec1.Code)
	}
	var quedan int
	_ = d.QueryRow("SELECT COUNT(*) FROM idempotency_keys WHERE key = 'k-falla'").Scan(&quedan)
	if quedan != 0 {
		t.Errorf("rows left after a failure = %d, want 0", quedan)
	}

	rec2 := httptest.NewRecorder()
	mw.ServeHTTP(rec2, post(res, "k-falla"))
	if intentos != 2 || rec2.Code != http.StatusCreated {
		t.Fatalf("retry after the failure: attempts=%d code=%d, want 2 and 201", intentos, rec2.Code)
	}
}

// The key is scoped per user: the same string from two users is two different
// keys, not a collision that silently locks the second one out.
func TestSameKeyFromAnotherUserIsNotBlocked(t *testing.T) {
	d, _, res := setup(t)
	if _, err := d.Exec("INSERT INTO users (id, username, password_hash, color, language, role, created_at) VALUES ('u2','otra','x','slate','auto','user',0)"); err != nil {
		t.Fatal(err)
	}
	otra := &auth.Resolved{DB: d, Demo: false, User: &auth.User{ID: "u2", Username: "otra", Role: "user"}, SessionID: "s2", CSRFToken: "csrf"}

	ejecuciones := 0
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ejecuciones++
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"id":"x"}`)
	})
	mw := Middleware()(h)

	rec1 := httptest.NewRecorder()
	mw.ServeHTTP(rec1, post(res, "misma-clave"))
	rec2 := httptest.NewRecorder()
	mw.ServeHTTP(rec2, post(otra, "misma-clave"))

	if ejecuciones != 2 || rec1.Code != http.StatusCreated || rec2.Code != http.StatusCreated {
		t.Fatalf("runs=%d codes=(%d,%d), want 2 runs and two 201s", ejecuciones, rec1.Code, rec2.Code)
	}
}
