package integration

import (
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gnacho/deltos/server-go/internal/logger"
)

// captureRequests runs fn with the logger redirected and returns the wide
// events only. The route template can only be checked through the real router:
// chi fills the pattern during routing, so a hand-built request proves nothing.
func captureRequests(t *testing.T, fn func()) []map[string]any {
	t.Helper()
	var buf bytes.Buffer
	logger.SetOutput(&buf)
	logger.SetLevel(logger.Debug)
	t.Cleanup(func() { logger.SetOutput(&bytes.Buffer{}) })

	fn()

	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		if line == "" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			continue
		}
		if m["event"] == "request" {
			out = append(out, m)
		}
	}
	return out
}

// Logging the raw path gives one log series per task id and keeps ids that were
// never meant to be kept. The template is the whole point of the field.
func TestWideEventLogsTheRouteTemplate(t *testing.T) {
	ts, _, _, _ := boot(t)
	client := &http.Client{Timeout: 10 * time.Second}

	const id = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
	events := captureRequests(t, func() {
		res, err := client.Get(ts.URL + "/api/attachments/" + id)
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
	})

	if len(events) != 1 {
		t.Fatalf("expected 1 wide event, got %d: %v", len(events), events)
	}
	route, _ := events[0]["route"].(string)
	if route != "/api/attachments/{id}" {
		t.Errorf("route = %q, want /api/attachments/{id}", route)
	}
	if strings.Contains(route, id) {
		t.Errorf("the task id leaked into the route field: %q", route)
	}
	if _, present := events[0]["path"]; present {
		t.Errorf("the raw path is still being logged: %v", events[0]["path"])
	}
}

// Same id in the response and in the log, over real HTTP this time.
func TestWideEventRequestIDMatchesHeaderOverHTTP(t *testing.T) {
	ts, _, _, _ := boot(t)
	client := &http.Client{Timeout: 10 * time.Second}

	var header string
	events := captureRequests(t, func() {
		res, err := client.Get(ts.URL + "/api/auth/me")
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = res.Body.Close() }()
		header = res.Header.Get("X-Request-Id")
	})

	if header == "" {
		t.Fatal("the response carried no X-Request-Id")
	}
	if len(events) != 1 {
		t.Fatalf("expected 1 wide event, got %d", len(events))
	}
	if got := events[0]["request_id"]; got != header {
		t.Errorf("logged %v, returned %v: a report cannot be matched to a log line", got, header)
	}
}

// A status alone does not say what went wrong. The domain code travels from
// errors.Write to the wide event through the response writer.
func TestWideEventCarriesTheErrorCode(t *testing.T) {
	ts, _, _, _ := boot(t)
	client := &http.Client{Timeout: 10 * time.Second}

	events := captureRequests(t, func() {
		res, err := client.Get(ts.URL + "/api/auth/me")
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
	})

	if len(events) != 1 {
		t.Fatalf("expected 1 wide event, got %d", len(events))
	}
	if events[0]["status"] != float64(http.StatusUnauthorized) {
		t.Fatalf("status = %v, want 401 (the fixture changed)", events[0]["status"])
	}
	code, _ := events[0]["error_code"].(string)
	if code == "" {
		t.Error("no error_code on a failed request")
	}
}

// /health is polled constantly and must stay out, which also pins that the
// exclusion survives the real middleware order.
func TestHealthEmitsNoWideEventThroughTheRouter(t *testing.T) {
	ts, _, _, _ := boot(t)
	client := &http.Client{Timeout: 10 * time.Second}

	events := captureRequests(t, func() {
		for range 3 {
			res, err := client.Get(ts.URL + "/health")
			if err != nil {
				t.Fatal(err)
			}
			_ = res.Body.Close()
		}
	})
	if len(events) != 0 {
		t.Errorf("/health emitted %d wide events", len(events))
	}
}

// The exclusion #382 left out: assets and SPA navigations are most of the
// traffic and say nothing. Through the real router, because the unit test for
// this uses an empty chi context, which is an assumption about how the static
// handler is reached rather than a demonstration of it (#386).
func TestStaticRequestsEmitNoWideEvent(t *testing.T) {
	ts, _, _, dir := boot(t)
	client := &http.Client{Timeout: 10 * time.Second}

	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html>spa"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "asset.js"), []byte("export {}"), 0o600); err != nil {
		t.Fatal(err)
	}

	events := captureRequests(t, func() {
		for _, p := range []string{"/", "/asset.js", "/some/spa/route"} {
			res, err := client.Get(ts.URL + p)
			if err != nil {
				t.Fatal(err)
			}
			if res.StatusCode >= 400 {
				t.Fatalf("%s returned %d: the fixture is not serving statics", p, res.StatusCode)
			}
			_ = res.Body.Close()
		}
	})

	if len(events) != 0 {
		t.Errorf("static traffic emitted %d wide events: %v", len(events), events)
	}
}

// The other half: a real API route must still be logged. Without this the fix
// above could silence everything and the suite would stay green.
func TestAPIRequestsStillEmitWideEventsAfterTheStaticExclusion(t *testing.T) {
	ts, _, _, _ := boot(t)
	client := &http.Client{Timeout: 10 * time.Second}

	events := captureRequests(t, func() {
		res, err := client.Get(ts.URL + "/api/auth/me")
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
	})
	if len(events) != 1 {
		t.Fatalf("expected 1 wide event for an API request, got %d", len(events))
	}
	if events[0]["route"] != "/api/auth/me" {
		t.Errorf("route = %v, want /api/auth/me", events[0]["route"])
	}
}
