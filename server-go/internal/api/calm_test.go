package api

import (
	"net/http"
	"testing"
	"time"
)

func TestStreakForgivesOneMissedDay(t *testing.T) {
	now := time.Date(2026, 3, 31, 9, 0, 0, 0, time.Local) // crosses the EU DST change
	set := func(daysAgo ...int) map[string]bool {
		m := map[string]bool{}
		for _, n := range daysAgo {
			m[localDay(now.AddDate(0, 0, -n).UnixMilli())] = true
		}
		return m
	}
	for name, c := range map[string]struct {
		days map[string]bool
		want int
	}{
		"empty":                {set(), 0},
		"run":                  {set(0, 1, 2, 3, 4), 5},
		"today pending":        {set(1, 2), 2},
		"one gap":              {set(0, 2, 3), 3},
		"yesterday missed":     {set(2, 3), 2},
		"two missed in a row":  {set(0, 3, 4), 1},
		"two missed until now": {set(3, 4), 0},
	} {
		if got := streakDays(c.days, now.UnixMilli()); got != c.want {
			t.Errorf("%s: got %d, want %d", name, got, c.want)
		}
	}
}

func TestQuietHours(t *testing.T) {
	ts, _, _ := bootAPI(t)
	s := loginAdmin(t, ts)
	const path = "/api/push/quiet-hours"
	res, body := doReq(t, ts, http.MethodGet, path, nil, s.headers())
	if m := decodeMap(t, body); res.StatusCode != 200 || m["start"] != nil {
		t.Fatalf("default: %d %s", res.StatusCode, body)
	}
	for _, bad := range []map[string]any{
		{"start": 24, "end": 8}, {"start": 22}, {"start": 8, "end": 8}, {"start": 22, "end": 8, "tz": "Nope/Nope"},
	} {
		if res, body := doReq(t, ts, http.MethodPut, path, bad, s.headers()); res.StatusCode != 422 {
			t.Errorf("%v accepted: %d %s", bad, res.StatusCode, body)
		}
	}
	if res, body := doReq(t, ts, http.MethodPut, path, map[string]any{"start": 22, "end": 8, "tz": "Atlantic/Canary"}, s.headers()); res.StatusCode != 200 {
		t.Fatalf("put: %d %s", res.StatusCode, body)
	}
	_, body = doReq(t, ts, http.MethodGet, path, nil, s.headers())
	if m := decodeMap(t, body); m["start"] != 22.0 || m["end"] != 8.0 || m["tz"] != "Atlantic/Canary" {
		t.Fatalf("stored: %s", body)
	}
	if res, _ := doReq(t, ts, http.MethodPut, path, map[string]any{"start": nil, "end": nil}, s.headers()); res.StatusCode != 200 {
		t.Fatal("clearing the window failed")
	}
}

func TestTaskSizeAndSlips(t *testing.T) {
	ts, _, _ := bootAPI(t)
	s := loginAdmin(t, ts)
	id := createTask(t, ts, s, createProject(t, ts, s, "P"), "T")
	patch := func(b map[string]any) (int, map[string]any) {
		res, body := doReq(t, ts, http.MethodPatch, "/api/tasks/"+id, b, s.headers())
		task, _ := decodeMap(t, body)["task"].(map[string]any)
		return res.StatusCode, task
	}
	if code, task := patch(map[string]any{"size": "s"}); code != 200 || task["size"] != "s" {
		t.Fatalf("size: %d %v", code, task)
	}
	if code, _ := patch(map[string]any{"size": "xl"}); code != 422 {
		t.Fatalf("invalid size accepted: %d", code)
	}
	if code, task := patch(map[string]any{"size": nil}); code != 200 || task["size"] != nil {
		t.Fatalf("clear size: %d %v", code, task)
	}
	_, task := patch(map[string]any{"due_date": "2026-05-10"})
	base := task["slips"].(float64)
	_, task = patch(map[string]any{"due_date": "2026-05-11"})
	if task["slips"].(float64) != base+1 {
		t.Fatalf("postponing must count: %v", task["slips"])
	}
	if _, task = patch(map[string]any{"due_date": "2026-05-10"}); task["slips"].(float64) != base+1 {
		t.Fatalf("moving earlier must not count: %v", task["slips"])
	}
}

func TestLanguageValidation(t *testing.T) {
	ts, _, _ := bootAPI(t)
	s := loginAdmin(t, ts)
	for lang, want := range map[string]int{"auto": 200, "ja": 200, "ru": 200, "xx": 422} {
		if res, body := doReq(t, ts, http.MethodPut, "/api/auth/profile", map[string]any{"language": lang}, s.headers()); res.StatusCode != want {
			t.Errorf("%s: got %d, want %d (%s)", lang, res.StatusCode, want, body)
		}
	}
}
