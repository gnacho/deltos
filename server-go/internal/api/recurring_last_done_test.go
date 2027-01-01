package api

import (
	"net/http"
	"testing"
)

// last_completed_at is when the task was done, not when it was last edited or
// archived (#449).
func TestRecurringLastCompleted(t *testing.T) {
	ts, prod, _ := bootAPI(t)
	s := loginAdmin(t, ts)
	project := createProject(t, ts, s, "Casa")
	create := func(title string) string {
		t.Helper()
		res, b := doReq(t, ts, http.MethodPost, "/api/tasks", map[string]any{
			"project_id": project, "title": title, "due_date": "2099-01-05",
			"recurrence": map[string]any{"freq": "weekly", "interval": 1, "weekdays": nil, "mode": "due"},
		}, s.headers())
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("create: %d %s", res.StatusCode, b)
		}
		return decodeMap(t, b)["task"].(map[string]any)["id"].(string)
	}
	done, archived := create("done"), create("archived")
	if res, b := doReq(t, ts, http.MethodPost, "/api/tasks/"+done+"/move", map[string]any{"column": "hecho", "position": 0}, s.headers()); res.StatusCode != http.StatusOK {
		t.Fatalf("move: %d %s", res.StatusCode, b)
	}
	if _, err := prod.Exec("UPDATE tasks SET done_at = 1000, updated_at = 9000 WHERE id = ?", done); err != nil {
		t.Fatal(err)
	}
	if _, err := prod.Exec("UPDATE tasks SET archived_at = 9000 WHERE id = ?", archived); err != nil {
		t.Fatal(err)
	}
	_, b := doReq(t, ts, http.MethodGet, "/api/tasks/recurring", nil, s.headers())
	got := map[string]any{}
	for _, x := range decodeMap(t, b)["series"].([]any) {
		m := x.(map[string]any)
		got[m["title"].(string)] = m["last_completed_at"]
	}
	if v, _ := got["done"].(float64); v != 1000 {
		t.Errorf("done: last_completed_at = %v, want 1000", got["done"])
	}
	if v, ok := got["archived"]; !ok || v != nil {
		t.Errorf("archived: last_completed_at = %v (listed %v), want null", v, ok)
	}
}
