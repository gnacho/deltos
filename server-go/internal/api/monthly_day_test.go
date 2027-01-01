package api

import (
	"net/http"
	"testing"
)

// The day of a monthly series survives a short month, an edit of its rule and
// being completed from Home Assistant, which also keeps the size (#427).
func TestMonthlyDaySurvivesShortMonth(t *testing.T) {
	ts, prod, _ := bootAPI(t)
	s := loginAdmin(t, ts)
	project := createProject(t, ts, s, "Casa")
	rule := func(interval int) map[string]any {
		return map[string]any{"freq": "monthly", "interval": interval, "weekdays": nil, "mode": "due"}
	}
	res, b := doReq(t, ts, http.MethodPost, "/api/tasks", map[string]any{
		"project_id": project, "title": "Alquiler", "due_date": "2099-01-31", "size": "s", "recurrence": rule(2),
	}, s.headers())
	if res.StatusCode != 201 {
		t.Fatalf("create: %d %s", res.StatusCode, b)
	}
	id := decodeMap(t, b)["task"].(map[string]any)["id"].(string)
	open := func() (id, due, size string) {
		t.Helper()
		if err := prod.QueryRow(`SELECT id, due_date, COALESCE(size, '') FROM tasks WHERE title = 'Alquiler' AND "column" = 'nuevo'`).Scan(&id, &due, &size); err != nil {
			t.Fatal(err)
		}
		return
	}
	patch := func(id string, body map[string]any) {
		t.Helper()
		if res, b := doReq(t, ts, http.MethodPatch, "/api/tasks/"+id, body, s.headers()); res.StatusCode != 200 {
			t.Fatalf("patch: %d %s", res.StatusCode, b)
		}
	}
	patch(id, map[string]any{"recurrence": rule(1)})
	if res, b := doReq(t, ts, http.MethodPost, "/api/tasks/"+id+"/move", map[string]any{"column": "hecho", "position": 0}, s.headers()); res.StatusCode != 200 {
		t.Fatalf("move: %d %s", res.StatusCode, b)
	}
	id, due, _ := open()
	if due != "2099-02-28" {
		t.Fatalf("february = %s", due)
	}
	// The client sends the rule without the remembered day.
	patch(id, map[string]any{"recurrence": rule(3)})
	patch(id, map[string]any{"recurrence": rule(1)})

	_, b = doReq(t, ts, http.MethodPost, "/api/ha/token", map[string]any{"username": "admin"}, s.headers())
	bearer := map[string]string{"Authorization": "Bearer " + decodeMap(t, b)["token"].(string)}
	res, b = doReq(t, ts, http.MethodPatch, "/api/ha/tasks/"+id+"/complete", nil, bearer)
	if res.StatusCode != 200 {
		t.Fatalf("ha complete: %d %s", res.StatusCode, b)
	}
	next, due, size := open()
	if due != "2099-03-31" || size != "s" {
		t.Fatalf("march = %s, size %q", due, size)
	}
	if got := decodeMap(t, b)["next"].(map[string]any); got["id"] != next || got["title"] != "Alquiler" {
		t.Fatalf("ha next: %v", got)
	}
}
