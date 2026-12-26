package push

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"

	"github.com/gnacho/deltos/server-go/internal/ids"
)

// Issue #396: the queue was grouped by (user, tipo, severity) but deleted by
// (user, tipo). Two severities of the same type produced two groups, the first
// DELETE wiped the rows of both, and the second was sent anyway with a count of
// rows that no longer existed. The user got two partial digests, one saying 2
// and another saying 1, instead of one saying 3.
//
// It is reachable: the daily digest emits 'high' or 'normal' for the same
// 'vencimiento' type depending on whether anything is overdue.
func TestFlushSendsOneDigestPerUserAndTipo(t *testing.T) {
	d := testDB(t)
	uid := mkUser(t, d, "u1", "es")
	s := svcKeys(t, d)
	mkSub(t, d, uid, "https://push.example/1")

	// Two 'normal' and one 'high' of the same type, as a night of quiet hours
	// spanning a due date would leave them. No quiet-hours row, so the flush
	// delivers straight away.
	ahora := time.Now().UnixMilli()
	for _, sev := range []string{"normal", "normal", "high"} {
		if _, err := d.Exec(
			"INSERT INTO notification_queue (id, user_id, tipo, severity, datos_json, created_at) VALUES (?, ?, 'vencimiento', ?, '{}', ?)",
			ids.New(), uid, sev, ahora); err != nil {
			t.Fatal(err)
		}
	}

	var enviados []string
	s.SetSendFn(func(_ *webpush.Subscription, payload []byte, _ *webpush.Options) (int, error) {
		enviados = append(enviados, string(payload))
		return 201, nil
	})
	s.FlushNotificationQueue(d, false)

	if len(enviados) != 1 {
		t.Fatalf("sent %d digests, want exactly 1: %v", len(enviados), enviados)
	}
	var payload map[string]any
	if err := json.Unmarshal([]byte(enviados[0]), &payload); err != nil {
		t.Fatalf("payload not JSON: %v", err)
	}
	cuerpo, _ := payload["body"].(string)
	// The three queued rows must be counted in the one digest, not split.
	if !strings.Contains(cuerpo, "3") {
		t.Errorf("the digest must report all 3 queued changes, body = %q", cuerpo)
	}

	var n int
	_ = d.QueryRow("SELECT COUNT(*) FROM notification_queue").Scan(&n)
	if n != 0 {
		t.Errorf("queue after flush = %d, want 0", n)
	}
}

// Different types stay separate: the consolidation is per user+tipo, not per
// user, so merging must not go one step too far.
func TestFlushKeepsDifferentTiposApart(t *testing.T) {
	d := testDB(t)
	uid := mkUser(t, d, "u1", "es")
	s := svcKeys(t, d)
	mkSub(t, d, uid, "https://push.example/1")

	ahora := time.Now().UnixMilli()
	for _, tipo := range []string{"vencimiento", "tarea_movida"} {
		if _, err := d.Exec(
			"INSERT INTO notification_queue (id, user_id, tipo, severity, datos_json, created_at) VALUES (?, ?, ?, 'normal', '{}', ?)",
			ids.New(), uid, tipo, ahora); err != nil {
			t.Fatal(err)
		}
	}

	envios := 0
	s.SetSendFn(func(*webpush.Subscription, []byte, *webpush.Options) (int, error) {
		envios++
		return 201, nil
	})
	s.FlushNotificationQueue(d, false)

	if envios != 2 {
		t.Errorf("sent %d digests for 2 distinct tipos, want 2", envios)
	}
	var n int
	_ = d.QueryRow("SELECT COUNT(*) FROM notification_queue").Scan(&n)
	if n != 0 {
		t.Errorf("queue after flush = %d, want 0", n)
	}
}

// The merged digest carries the highest severity of what it covers, so a user
// with min_severity 'high' still hears about an overdue item that arrived
// alongside ordinary ones.
func TestMergedDigestKeepsTheHighestSeverity(t *testing.T) {
	d := testDB(t)
	uid := mkUser(t, d, "u1", "es")
	s := svcKeys(t, d)
	mkSub(t, d, uid, "https://push.example/1")

	if _, err := d.Exec(
		"INSERT INTO notification_preferences (user_id, tipo, enabled, min_severity, updated_at) VALUES (?, 'resumen', 1, 'high', ?)",
		uid, time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}

	ahora := time.Now().UnixMilli()
	for _, sev := range []string{"normal", "high"} {
		if _, err := d.Exec(
			"INSERT INTO notification_queue (id, user_id, tipo, severity, datos_json, created_at) VALUES (?, ?, 'vencimiento', ?, '{}', ?)",
			ids.New(), uid, sev, ahora); err != nil {
			t.Fatal(err)
		}
	}

	envios := 0
	s.SetSendFn(func(*webpush.Subscription, []byte, *webpush.Options) (int, error) {
		envios++
		return 201, nil
	})
	s.FlushNotificationQueue(d, false)

	// Grouping by the first row's severity alone ('normal') would have it
	// filtered out by min_severity 'high' and the user would hear nothing.
	if envios != 1 {
		t.Errorf("sent %d, want 1: the merged digest must take the highest severity", envios)
	}
}
