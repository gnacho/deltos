package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/gnacho/deltos/server-go/internal/db"
)

// decisionFile uploads a file to a decision (or to one of its solutions) and
// returns its path on disk.
func decisionFile(t *testing.T, ts *httptest.Server, prod *db.DB, s session, dir, decisionID, solutionID, name string) string {
	t.Helper()
	if res, b := decisionUpload(t, ts, s, decisionID, solutionID, name, "text/plain", "content"); res.StatusCode != http.StatusCreated {
		t.Fatalf("upload: %d %s", res.StatusCode, b)
	}
	var stored string
	if err := prod.QueryRow("SELECT stored_name FROM decision_attachments WHERE filename = ?", name).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	return filepath.Join(dir, "uploads", stored)
}

func fileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// block replaces a file with a directory that has content, which cannot be
// removed as a file. The returned function makes it removable again.
func block(t *testing.T, path string) func() {
	t.Helper()
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(path, "content"), 0o700); err != nil {
		t.Fatal(err)
	}
	return func() {
		if err := os.Remove(filepath.Join(path, "content")); err != nil {
			t.Fatal(err)
		}
	}
}

func TestSolutionDeleteRemovesFiles(t *testing.T) {
	ts, prod, dir := bootAPI(t)
	s := loginAdmin(t, ts)
	decision := createDecision(t, ts, s, createProject(t, ts, s, "Casa"), "Suelo")
	solution := createSolution(t, ts, s, decision, "Madera")
	del := func() int {
		res, _ := doReq(t, ts, http.MethodDelete, "/api/decisions/"+decision+"/solutions/"+solution, nil, s.headers())
		return res.StatusCode
	}
	own := decisionFile(t, ts, prod, s, dir, decision, solution, "own.txt")
	blocked := decisionFile(t, ts, prod, s, dir, decision, solution, "blocked.txt")
	shared := decisionFile(t, ts, prod, s, dir, decision, solution, "shared.txt")
	general := decisionFile(t, ts, prod, s, dir, decision, "", "general.txt")
	if _, err := prod.Exec("UPDATE decision_attachments SET stored_name = ? WHERE filename = 'general.txt'", filepath.Base(shared)); err != nil {
		t.Fatal(err)
	}

	unblock := block(t, blocked)
	if code := del(); code != http.StatusInternalServerError {
		t.Errorf("delete with a file that cannot be removed = %d, want 500", code)
	}
	var left int
	if err := prod.QueryRow("SELECT COUNT(*) FROM decision_attachments WHERE solution_id = ?", solution).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != 1 {
		t.Errorf("attachments kept = %d, want 1", left)
	}
	unblock()
	if code := del(); left == 1 && code != http.StatusNoContent {
		t.Errorf("second delete = %d, want 204", code)
	}
	for path, want := range map[string]bool{own: false, blocked: false, shared: true, general: true} {
		if got := fileExists(path); got != want {
			t.Errorf("%s on disk = %v, want %v", filepath.Base(path), got, want)
		}
	}
}

func TestProjectDeleteRemovesDecisionFiles(t *testing.T) {
	ts, prod, dir := bootAPI(t)
	s := loginAdmin(t, ts)
	project := createProject(t, ts, s, "Casa")
	decision := createDecision(t, ts, s, project, "Suelo")
	other := createDecision(t, ts, s, createProject(t, ts, s, "Otro"), "Techo")
	del := func() int {
		res, _ := doReq(t, ts, http.MethodDelete, "/api/projects/"+project, nil, s.headers())
		return res.StatusCode
	}
	general := decisionFile(t, ts, prod, s, dir, decision, "", "general.txt")
	solution := decisionFile(t, ts, prod, s, dir, decision, createSolution(t, ts, s, decision, "Madera"), "solution.txt")
	blocked := decisionFile(t, ts, prod, s, dir, decision, "", "blocked.txt")
	kept := decisionFile(t, ts, prod, s, dir, other, "", "kept.txt")
	task := createTask(t, ts, s, project, "Medir")
	if res, b := uploadAttachment(t, ts, s, task, "task.txt", "text/plain", "content"); res.StatusCode != http.StatusCreated {
		t.Fatalf("upload: %d %s", res.StatusCode, b)
	}
	var stored string
	if err := prod.QueryRow("SELECT stored_name FROM attachments WHERE task_id = ?", task).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	taskFile := filepath.Join(dir, "uploads", stored)

	unblock := block(t, blocked)
	code := del()
	if code != http.StatusInternalServerError {
		t.Errorf("delete with a file that cannot be removed = %d, want 500", code)
	}
	if !fileExists(taskFile) {
		t.Error("the project was kept but its task lost the file")
	}
	unblock()
	if second := del(); code == http.StatusInternalServerError && second != http.StatusNoContent {
		t.Errorf("second delete = %d, want 204", second)
	}
	for path, want := range map[string]bool{general: false, solution: false, blocked: false, taskFile: false, kept: true} {
		if got := fileExists(path); got != want {
			t.Errorf("%s on disk = %v, want %v", filepath.Base(path), got, want)
		}
	}
}
