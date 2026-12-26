package logger

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

// capture redirects the root sink and returns the decoded lines. Every
// component logger is a Child of root, so this covers them too, which is the
// point of the shared sink.
func capture(t *testing.T, fn func(*Logger)) []map[string]any {
	t.Helper()
	var buf bytes.Buffer
	SetOutput(&buf)
	SetLevel(Debug)
	t.Cleanup(func() { SetOutput(&bytes.Buffer{}) })

	fn(L())

	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		if line == "" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			t.Fatalf("line is not JSON: %q (%v)", line, err)
		}
		out = append(out, m)
	}
	return out
}

// The trap object from docs/logging.md: one field per canonical key, plus the
// substring rules. This is the test that section called the deployment smoke
// test, which only ever existed for the Node backend (#382).
func TestRedactionCensorsEveryCanonicalKey(t *testing.T) {
	sensitive := []string{
		"password", "passwd", "pwd", "secret", "token", "access_token",
		"refresh_token", "id_token", "api_key", "apikey", "authorization",
		"auth", "cookie", "set-cookie", "session", "session_id", "email",
		"credentials", "private_key", "client_secret",
		// substring rules
		"user_token", "SECRET_THING", "Password_Confirm", "vapid_private_token",
		// case is not a defence
		"PASSWORD", "Authorization", "Cookie",
	}
	kv := make([]any, 0, len(sensitive)*2)
	for _, k := range sensitive {
		kv = append(kv, k, "hunter2-should-never-appear")
	}

	lines := capture(t, func(l *Logger) { l.Info("trap", kv...) })
	if len(lines) != 1 {
		t.Fatalf("expected 1 line, got %d", len(lines))
	}
	for _, k := range sensitive {
		if got := lines[0][k]; got != redactedValue {
			t.Errorf("%s = %v, want %s", k, got, redactedValue)
		}
	}
}

// Redaction must not eat the fields the application actually logs. These are
// taken from the real call sites across the module: a false positive here is a
// log line that silently loses its payload.
func TestRedactionLeavesLegitimateKeys(t *testing.T) {
	safe := map[string]any{
		"action": "move", "count": 3.0, "route": "/api/tasks/{id}",
		"status": 200.0, "table": "tasks", "rows": 12.0, "username": "mar",
		"reason": "expired", "key": "session_secret", "sessions": 4.0,
		"user_id_hash": "u_0123456789ab", "request_id": "abc", "size": 99.0,
		"retention_days": 30.0, "data_dir": "/opt/deltos/data",
	}
	kv := make([]any, 0, len(safe)*2)
	for k, v := range safe {
		kv = append(kv, k, v)
	}

	lines := capture(t, func(l *Logger) { l.Info("safe", kv...) })
	for k, want := range safe {
		if got := lines[0][k]; got != want {
			t.Errorf("%s = %v, want %v (redaction is too greedy)", k, got, want)
		}
	}
}

// "key" is a legitimate field name whose VALUE may mention a secret. Redaction
// is by key, so the value passes through: this pins that the rules are not
// quietly turned into a scan over values, which would mangle real data.
func TestRedactionIsByKeyNotByValue(t *testing.T) {
	lines := capture(t, func(l *Logger) { l.Info("kv_read", "key", "session_secret") })
	if got := lines[0]["key"]; got != "session_secret" {
		t.Errorf("key = %v, want session_secret", got)
	}
}

// A child logger must inherit redaction, including on its own bound fields.
func TestRedactionAppliesToChildFields(t *testing.T) {
	lines := capture(t, func(l *Logger) {
		l.Child(map[string]any{"component": "push", "api_key": "nope"}).Info("sent")
	})
	if got := lines[0]["component"]; got != "push" {
		t.Errorf("component = %v, want push", got)
	}
	if got := lines[0]["api_key"]; got != redactedValue {
		t.Errorf("api_key = %v, want %s", got, redactedValue)
	}
}

// time, level and event are written after the caller's fields, so a field with
// one of those names cannot forge the envelope.
func TestEnvelopeCannotBeForged(t *testing.T) {
	lines := capture(t, func(l *Logger) {
		l.Error("real_event", "level", "info", "event", "fake_event")
	})
	if got := lines[0]["level"]; got != "error" {
		t.Errorf("level = %v, want error", got)
	}
	if got := lines[0]["event"]; got != "real_event" {
		t.Errorf("event = %v, want real_event", got)
	}
}

func TestUserHashFormatAndStability(t *testing.T) {
	const id = "9f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f"
	h := UserHash(id)

	if !strings.HasPrefix(h, "u_") {
		t.Errorf("hash %q does not start with u_", h)
	}
	if len(h) != 14 { // u_ + 12 hex
		t.Errorf("len(%q) = %d, want 14", h, len(h))
	}
	if strings.Contains(h, id) {
		t.Error("the hash carries the id it is supposed to replace")
	}
	if h != UserHash(id) {
		t.Error("not stable across calls: correlation would be impossible")
	}
	if h == UserHash("a-different-id") {
		t.Error("two ids collide")
	}
	if UserHash("") != "" {
		t.Errorf("UserHash(\"\") = %q, want empty: an anonymous request has no pseudonym", UserHash(""))
	}
}

// SetLevel has to reach children, which it did not before the shared sink.
func TestSetLevelAffectsChildren(t *testing.T) {
	var buf bytes.Buffer
	SetOutput(&buf)
	SetLevel(Warn)
	t.Cleanup(func() { SetOutput(&bytes.Buffer{}); SetLevel(Debug) })

	child := L().Child(map[string]any{"component": "api"})
	child.Info("below_the_floor")
	if buf.Len() != 0 {
		t.Errorf("child logged below the level: %s", buf.String())
	}
	child.Warn("at_the_floor")
	if !strings.Contains(buf.String(), "at_the_floor") {
		t.Errorf("child did not log at the level: %s", buf.String())
	}
}
