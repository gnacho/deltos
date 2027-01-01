package api

import (
	"net/http"
	"strings"
	"testing"
)

func taskOf(t *testing.T, body []byte) map[string]any {
	t.Helper()
	return decodeMap(t, body)["task"].(map[string]any)
}

func TestReschedule(t *testing.T) {
	ts, _, _ := bootAPI(t)
	s := loginAdmin(t, ts)
	p := createProject(t, ts, s, "P")
	a, b := createTask(t, ts, s, p, "a"), createTask(t, ts, s, p, "b")
	get := func(id string) map[string]any {
		_, body := doReq(t, ts, http.MethodGet, "/api/tasks/"+id, nil, s.headers())
		return taskOf(t, body)
	}
	send := func(items ...map[string]any) int {
		res, _ := doReq(t, ts, http.MethodPost, "/api/tasks/reschedule", map[string]any{"items": items}, s.headers())
		return res.StatusCode
	}
	item := func(id, due string) map[string]any { return map[string]any{"id": id, "due_date": due} }
	if c := send(item(a, "2026-01-02"), item(b, "2026-01-03")); c != 204 {
		t.Fatalf("got %d", c)
	}
	if c := send(item(a, "2026-02-02"), item(b, "2026-02-02")); c != 204 {
		t.Fatalf("got %d", c)
	}
	if g := get(a); g["due_date"] != "2026-02-02" || g["slips"] != 0.0 {
		t.Errorf("due %v slips %v", g["due_date"], g["slips"])
	}
	// All or none.
	if c := send(item(a, "2026-03-03"), item("nope", "2026-03-03")); c != 404 {
		t.Errorf("unknown task: %d", c)
	}
	if g := get(a); g["due_date"] != "2026-02-02" {
		t.Errorf("half applied: %v", g["due_date"])
	}
	if c := send(item(a, "2026-02-30")); c != 422 {
		t.Errorf("bad date: %d", c)
	}
	if c := send(); c != 422 {
		t.Errorf("empty: %d", c)
	}
	// Postponing one task by hand still counts.
	doReq(t, ts, http.MethodPatch, "/api/tasks/"+a, map[string]any{"due_date": "2026-04-01"}, s.headers())
	if g := get(a); g["slips"] != 1.0 {
		t.Errorf("slips %v, want 1", g["slips"])
	}
}

func TestNextStep(t *testing.T) {
	ts, _, _ := bootAPI(t)
	s := loginAdmin(t, ts)
	p := createProject(t, ts, s, "P")
	id := createTask(t, ts, s, p, "a")
	next := func() any {
		_, body := doReq(t, ts, http.MethodGet, "/api/tasks/"+id, nil, s.headers())
		if m, ok := taskOf(t, body)["next_step"].(map[string]any); ok {
			return m["title"]
		}
		return nil
	}
	add := func(title string, parent any) string {
		_, body := doReq(t, ts, http.MethodPost, "/api/tasks/"+id+"/subtasks", map[string]any{"title": title, "parent_id": parent}, s.headers())
		return decodeMap(t, body)["subtask"].(map[string]any)["id"].(string)
	}
	tick := func(sub string) {
		doReq(t, ts, http.MethodPatch, "/api/subtasks/"+sub, map[string]any{"done": true}, s.headers())
	}
	if next() != nil {
		t.Fatal("no steps, no next step")
	}
	one, two := add("one", nil), add("two \"x\"", nil)
	child := add("child", one)
	for _, c := range []struct {
		want any
		tick string
	}{{"child", child}, {"one", one}, {"two \"x\"", two}} {
		if got := next(); got != c.want {
			t.Fatalf("next = %v, want %v", got, c.want)
		}
		tick(c.tick)
	}
	if got := next(); got != nil {
		t.Fatalf("all done, got %v", got)
	}
}

// Limits count characters, not bytes.
func TestTitleLimitCountsCharacters(t *testing.T) {
	ts, _, _ := bootAPI(t)
	s := loginAdmin(t, ts)
	p := createProject(t, ts, s, "P")
	for n, want := range map[int]int{200: 201, 201: 422} {
		res, _ := doReq(t, ts, http.MethodPost, "/api/tasks", map[string]any{"project_id": p, "title": strings.Repeat("あ", n)}, s.headers())
		if res.StatusCode != want {
			t.Errorf("%d characters: %d, want %d", n, res.StatusCode, want)
		}
	}
}
