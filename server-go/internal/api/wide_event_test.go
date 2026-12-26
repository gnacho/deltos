package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/gnacho/deltos/server-go/internal/logger"
)

// withRoute attaches the chi context a matched route would have left behind.
// Without it a request looks like one that fell through to r.NotFound, which
// since #386 is skipped: these tests are about API requests, so they have to
// look like API requests.
func withRoute(req *http.Request, pattern string) *http.Request {
	rctx := chi.NewRouteContext()
	rctx.RoutePatterns = []string{pattern}
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

// wideEvent touches nothing on the Server, so a zero value is enough here and
// the test stays about the log contract instead of about booting a stack.
func captureWideEvent(t *testing.T, h http.Handler, req *http.Request) (*httptest.ResponseRecorder, []map[string]any) {
	t.Helper()
	var buf bytes.Buffer
	logger.SetOutput(&buf)
	logger.SetLevel(logger.Debug)
	t.Cleanup(func() { logger.SetOutput(&bytes.Buffer{}) })

	rec := httptest.NewRecorder()
	(&Server{}).wideEvent(h).ServeHTTP(rec, req)

	var lines []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		if line == "" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			t.Fatalf("line is not JSON: %q", line)
		}
		lines = append(lines, m)
	}
	return rec, lines
}

func okHandler(status int) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
	})
}

// The field exists to let a user report "it failed" and have someone find the
// line. Before #382 the logged id never left the process, so it correlated
// with nothing.
func TestWideEventRequestIDReachesTheClient(t *testing.T) {
	rec, lines := captureWideEvent(t, okHandler(http.StatusOK),
		withRoute(httptest.NewRequest(http.MethodGet, "/api/bootstrap", nil), "/api/bootstrap"))

	header := rec.Header().Get("X-Request-Id")
	if header == "" {
		t.Fatal("no X-Request-Id response header")
	}
	if len(lines) != 1 {
		t.Fatalf("expected 1 wide event, got %d", len(lines))
	}
	if got := lines[0]["request_id"]; got != header {
		t.Errorf("logged request_id = %v, header = %v: they must be the same id", got, header)
	}
}

// An inbound header is not echoed: it would put attacker-controlled text in
// the log and in the response.
func TestWideEventIgnoresInboundRequestID(t *testing.T) {
	req := withRoute(httptest.NewRequest(http.MethodGet, "/api/bootstrap", nil), "/api/bootstrap")
	req.Header.Set("X-Request-Id", "injected\"value")

	rec, lines := captureWideEvent(t, okHandler(http.StatusOK), req)
	if got := rec.Header().Get("X-Request-Id"); got == "injected\"value" {
		t.Error("the inbound id was echoed back")
	}
	if got, ok := lines[0]["request_id"].(string); !ok || strings.Contains(got, "injected") {
		t.Errorf("request_id = %v, the inbound value leaked into the log", lines[0]["request_id"])
	}
}

// A 500 logged at info is a 500 nobody gets alerted on.
func TestWideEventLevelFollowsStatus(t *testing.T) {
	for _, tc := range []struct {
		status int
		want   string
	}{
		{http.StatusOK, "info"},
		{http.StatusNotFound, "info"},
		{http.StatusUnprocessableEntity, "info"},
		{http.StatusInternalServerError, "error"},
		{http.StatusBadGateway, "error"},
	} {
		_, lines := captureWideEvent(t, okHandler(tc.status),
			withRoute(httptest.NewRequest(http.MethodGet, "/api/bootstrap", nil), "/api/bootstrap"))
		if len(lines) != 1 {
			t.Fatalf("status %d: expected 1 event, got %d", tc.status, len(lines))
		}
		if got := lines[0]["level"]; got != tc.want {
			t.Errorf("status %d logged at %v, want %s", tc.status, got, tc.want)
		}
		if got := lines[0]["status"]; got != float64(tc.status) {
			t.Errorf("status field = %v, want %d", got, tc.status)
		}
	}
}

// /health every few seconds and a long-lived SSE stream are 80-95 % of the
// volume and say nothing.
func TestWideEventSkipsHealthAndEvents(t *testing.T) {
	for _, path := range []string{"/health", "/api/events"} {
		rec, lines := captureWideEvent(t, okHandler(http.StatusOK),
			httptest.NewRequest(http.MethodGet, path, nil))
		if len(lines) != 0 {
			t.Errorf("%s emitted a wide event: %v", path, lines)
		}
		if rec.Code != http.StatusOK {
			t.Errorf("%s: the handler did not run (status %d)", path, rec.Code)
		}
	}
}

// An anonymous request has no pseudonym, and must not have an empty-string
// hash that looks like one.
func TestWideEventHashesAnonymousUserToEmpty(t *testing.T) {
	_, lines := captureWideEvent(t, okHandler(http.StatusUnauthorized),
		withRoute(httptest.NewRequest(http.MethodGet, "/api/bootstrap", nil), "/api/bootstrap"))
	if got := lines[0]["user_id_hash"]; got != "" {
		t.Errorf("user_id_hash = %v, want empty for an unauthenticated request", got)
	}
	if _, present := lines[0]["user_id"]; present {
		t.Error("user_id is still being logged unhashed")
	}
}

// The exclusion the #382 work missed: a successful GET/HEAD that matched no
// route is a static asset or an SPA navigation. A matrix rather than a single
// case, because the previous test only covered the paths I had thought of and
// passed while this one was broken (#386).
//
// No chi route context here, so RoutePattern is empty: exactly the situation of
// a request falling through to r.NotFound.
func TestWideEventSkipsSuccessfulStaticRequests(t *testing.T) {
	for _, tc := range []struct {
		name   string
		method string
		status int
		logged bool
	}{
		{"asset served", http.MethodGet, http.StatusOK, false},
		{"asset HEAD", http.MethodHead, http.StatusOK, false},
		{"SPA navigation", http.MethodGet, http.StatusNoContent, false},
		{"redirect", http.MethodGet, http.StatusMovedPermanently, false},
		{"missing asset", http.MethodGet, http.StatusNotFound, true},
		{"server error on a file", http.MethodGet, http.StatusInternalServerError, true},
		{"POST to the fallback", http.MethodPost, http.StatusOK, true},
		{"DELETE to the fallback", http.MethodDelete, http.StatusOK, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, lines := captureWideEvent(t, okHandler(tc.status),
				httptest.NewRequest(tc.method, "/assets/index-abc123.js", nil))
			if tc.logged && len(lines) != 1 {
				t.Errorf("%s %d: expected a wide event, got %d", tc.method, tc.status, len(lines))
			}
			if !tc.logged && len(lines) != 0 {
				t.Errorf("%s %d: should have been skipped, logged %v", tc.method, tc.status, lines)
			}
		})
	}
}
