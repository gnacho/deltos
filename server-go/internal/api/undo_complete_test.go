package api

import (
	"net/http"
	"testing"
)

// Undoing a completion takes back the points and the next instance, unless
// someone has already touched that instance (#446).
func TestUndoComplete(t *testing.T) {
	ts, prod, _ := bootAPI(t)
	s := loginAdmin(t, ts)
	project := createProject(t, ts, s, "Casa")
	post := func(path string, body map[string]any) map[string]any {
		t.Helper()
		res, b := doReq(t, ts, http.MethodPost, path, body, s.headers())
		if res.StatusCode >= 300 {
			t.Fatalf("%s: %d %s", path, res.StatusCode, b)
		}
		return decodeMap(t, b)
	}
	count := func(q string, args ...any) (n int) {
		t.Helper()
		if err := prod.QueryRow(q, args...).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return
	}
	for _, how := range []string{"move", "done-and-archive"} {
		for _, touched := range []bool{false, true} {
			title := how
			if touched {
				title += " touched"
			}
			id := post("/api/tasks", map[string]any{
				"project_id": project, "title": title, "due_date": "2099-01-05",
				"recurrence": map[string]any{"freq": "weekly", "interval": 1, "weekdays": nil, "mode": "due"},
			})["task"].(map[string]any)["id"].(string)
			next, _ := post("/api/tasks/"+id+"/"+how, map[string]any{"column": "hecho", "position": 0})["next_id"].(string)
			if next == "" {
				t.Fatalf("%s: no next_id", title)
			}
			want := 1
			if touched {
				want = 2
				post("/api/tasks/"+next+"/comments", map[string]any{"body": "hola"})
			}
			post("/api/tasks/"+id+"/move", map[string]any{"column": "encurso", "position": 0, "undo_next": next})
			if n := count("SELECT COUNT(*) FROM tasks WHERE title = ?", title); n != want {
				t.Errorf("%s: %d tasks, want %d", title, n, want)
			}
			if n := count(`SELECT COUNT(*) FROM tasks WHERE id = ? AND "column" = 'encurso' AND done_at IS NULL AND archived_at IS NULL`, id); n != 1 {
				t.Errorf("%s: not reopened", title)
			}
			if n := count("SELECT COUNT(*) FROM gam_points_ledger WHERE task_id = ? AND reverted_at IS NULL", id); n != 0 {
				t.Errorf("%s: points kept", title)
			}
		}
	}
	// An unrelated task is never removed.
	other := createTask(t, ts, s, project, "other")
	id := createTask(t, ts, s, project, "plain")
	if next := post("/api/tasks/"+id+"/move", map[string]any{"column": "hecho", "position": 0})["next_id"]; next != nil {
		t.Errorf("plain task has next_id %v", next)
	}
	post("/api/tasks/"+id+"/move", map[string]any{"column": "nuevo", "position": 0, "undo_next": other})
	if n := count("SELECT COUNT(*) FROM tasks WHERE id = ?", other); n != 1 {
		t.Error("unrelated task removed")
	}
}
