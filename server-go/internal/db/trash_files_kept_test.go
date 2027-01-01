package db

import (
	"os"
	"path/filepath"
	"testing"
)

// A file that cannot be removed keeps its row for the next run, and a file
// another row still uses stays on disk. Neither stops the rest of the purge.
func TestHourlyMaintenanceKeepsReferences(t *testing.T) {
	d := openTemp(t)
	dir := t.TempDir()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := d.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	count := func(q string) int {
		t.Helper()
		var n int
		if err := d.QueryRow(q).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	onDisk := func(name string) bool {
		_, err := os.Stat(filepath.Join(dir, name))
		return err == nil
	}
	write := func(name string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	old := now() - 31*24*60*60*1000
	exec(`INSERT INTO users (id, username, password_hash, created_at) VALUES ('u','n','x',1)`)
	exec(`INSERT INTO projects (id, name, created_at) VALUES ('p','P',1)`)
	for id, deleted := range map[string]any{"stuck": old, "free": old, "live": nil} {
		exec(`INSERT INTO tasks (id, project_id, title, created_at, updated_at, deleted_at) VALUES (?,'p','t',1,1,?)`, id, deleted)
	}
	exec(`INSERT INTO decisions (id, project_id, title, created_by, created_at, updated_at, deleted_at) VALUES ('d','p','d','u',1,1,?)`, old)
	exec(`INSERT INTO decision_solutions (id, decision_id, title, proposer_id, created_at, updated_at) VALUES ('s','d','s','u',1,1)`)
	exec(`INSERT INTO decision_attachments (id, decision_id, solution_id, filename, stored_name, size, uploaded_by, created_at) VALUES ('a','d','s','f','solution',1,'u',1)`)
	for _, a := range [][2]string{
		{"stuck", "blocked"}, {"stuck", "beside-blocked"},
		{"free", "alone"}, {"free", "shared"}, {"live", "shared"},
		{"free", "twice"}, {"free", "twice"}, {"free", "missing"},
	} {
		exec(`INSERT INTO attachments (id, task_id, filename, stored_name, size, created_at) VALUES (lower(hex(randomblob(8))),?,'f',?,1,1)`, a[0], a[1])
	}
	for _, name := range []string{"beside-blocked", "alone", "shared", "twice", "solution"} {
		write(name)
	}
	// A directory with content cannot be removed as a file.
	if err := os.Mkdir(filepath.Join(dir, "blocked"), 0o700); err != nil {
		t.Fatal(err)
	}
	write("blocked/content")

	d.HourlyMaintenance("test", dir)
	for name, want := range map[string]bool{"blocked": true, "beside-blocked": false, "alone": false, "shared": true, "twice": false, "solution": false} {
		if got := onDisk(name); got != want {
			t.Errorf("%s on disk = %v, want %v", name, got, want)
		}
	}
	if n := count(`SELECT COUNT(*) FROM attachments WHERE task_id = 'stuck'`); n != 1 {
		t.Errorf("attachments kept for the failed file = %d, want 1", n)
	}
	if n := count(`SELECT COUNT(*) FROM tasks WHERE id = 'free'`) + count(`SELECT COUNT(*) FROM decisions`); n != 0 {
		t.Errorf("purged rows left = %d, want 0", n)
	}

	if err := os.Remove(filepath.Join(dir, "blocked", "content")); err != nil {
		t.Fatal(err)
	}
	d.HourlyMaintenance("test", dir)
	if onDisk("blocked") || count(`SELECT COUNT(*) FROM tasks WHERE id = 'stuck'`) != 0 {
		t.Error("the next run did not finish the purge")
	}
	if !onDisk("shared") || count(`SELECT COUNT(*) FROM attachments`) != 1 {
		t.Error("the live task lost its attachment")
	}
}
