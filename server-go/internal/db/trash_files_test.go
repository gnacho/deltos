package db

import (
	"os"
	"path/filepath"
	"testing"
)

// Emptying the 30-day trash also removes the files of what it deletes, and
// only those (#429).
func TestHourlyMaintenanceRemovesTrashFiles(t *testing.T) {
	d := openTemp(t)
	dir := t.TempDir()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := d.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO users (id, username, password_hash, created_at) VALUES ('u','n','x',1)`)
	exec(`INSERT INTO projects (id, name, created_at) VALUES ('p','P',1)`)
	day := int64(24 * 60 * 60 * 1000)
	for name, deleted := range map[string]any{"old": now() - 31*day, "recent": now() - day, "live": nil} {
		exec(`INSERT INTO tasks (id, project_id, title, created_at, updated_at, deleted_at) VALUES (?,'p','t',1,1,?)`, name, deleted)
		exec(`INSERT INTO expenses (id, title, amount_cents, payer_id, spent_at, created_by, created_at, updated_at, deleted_at) VALUES (?,'e',1,'u',1,'u',1,1,?)`, name, deleted)
		exec(`INSERT INTO decisions (id, project_id, title, created_by, created_at, updated_at, deleted_at) VALUES (?,'p','d','u',1,1,?)`, name, deleted)
		for table, fk := range map[string]string{"attachments": "task_id", "expense_attachments": "expense_id", "decision_attachments": "decision_id"} {
			file := name + "-" + table
			exec(`INSERT INTO `+table+` (id, `+fk+`, filename, stored_name, size, uploaded_by, created_at) VALUES (?,?,'f',?,1,'u',1)`, file, name, file)
			if err := os.WriteFile(filepath.Join(dir, file), []byte("x"), 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
	d.HourlyMaintenance("test", dir)
	for _, table := range []string{"attachments", "expense_attachments", "decision_attachments"} {
		for name, want := range map[string]bool{"old": false, "recent": true, "live": true} {
			_, err := os.Stat(filepath.Join(dir, name+"-"+table))
			if got := err == nil; got != want {
				t.Errorf("%s-%s on disk = %v, want %v", name, table, got, want)
			}
		}
	}
}
