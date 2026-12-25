package main

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"github.com/gnacho/deltos/server-go/internal/db"

	_ "modernc.org/sqlite"
)

// The nightly timer calls `deltos-go backup <dataDir>` (deploy/deltos-backup.sh).
// Before #380 that entrypoint lived in a separate cmd/backup-cli that was never
// compiled or shipped, so the timer failed every night for two months without
// a single test noticing. These cover the subcommand itself.

func TestRunBackupWritesVerifiedCopy(t *testing.T) {
	dir := t.TempDir()
	d, err := db.Open(filepath.Join(dir, "app.db"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.Exec(
		"INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('u1', 'mar', 'x', 'admin', 1000)"); err != nil {
		t.Fatal(err)
	}
	if err := d.Close(); err != nil {
		t.Fatal(err)
	}

	if err := runBackup([]string{dir}); err != nil {
		t.Fatalf("runBackup: %v", err)
	}

	copies, err := filepath.Glob(filepath.Join(dir, "backups", "*.db"))
	if err != nil {
		t.Fatal(err)
	}
	if len(copies) != 1 {
		t.Fatalf("expected one backup, got %d", len(copies))
	}

	// A file is not a backup: open it and read the row back.
	c, err := sql.Open("sqlite", copies[0])
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = c.Close() }()
	var username string
	if err := c.QueryRow("SELECT username FROM users WHERE id = 'u1'").Scan(&username); err != nil {
		t.Fatalf("reading the copy: %v", err)
	}
	if username != "mar" {
		t.Fatalf("username = %q, want mar", username)
	}
}

func TestRunBackupReadsDataDirFromEnv(t *testing.T) {
	dir := t.TempDir()
	d, err := db.Open(filepath.Join(dir, "app.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err := d.Close(); err != nil {
		t.Fatal(err)
	}

	t.Setenv("DATA_DIR", dir)
	if err := runBackup(nil); err != nil {
		t.Fatalf("runBackup with DATA_DIR: %v", err)
	}
	copies, _ := filepath.Glob(filepath.Join(dir, "backups", "*.db"))
	if len(copies) != 1 {
		t.Fatalf("expected one backup, got %d", len(copies))
	}
}

func TestRunBackupWithoutDataDirFails(t *testing.T) {
	t.Setenv("DATA_DIR", "")
	if err := runBackup(nil); err == nil {
		t.Fatal("expected an error with no dataDir and no DATA_DIR")
	}
}

func TestRunBackupOnMissingDatabaseFails(t *testing.T) {
	// db.Open creates the file, so a bogus path has to fail on the directory.
	if err := runBackup([]string{filepath.Join(os.DevNull, "nope")}); err == nil {
		t.Fatal("expected an error for an unusable dataDir")
	}
}
