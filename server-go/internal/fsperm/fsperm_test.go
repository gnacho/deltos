package fsperm

import (
	"os"
	"path/filepath"
	"testing"
)

func TestTightenRemovesGroupAndOtherBits(t *testing.T) {
	root := t.TempDir()
	sub := filepath.Join(root, "backups")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	dbFile := filepath.Join(root, "app.db")
	if err := os.WriteFile(dbFile, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	backup := filepath.Join(sub, "2026-12-26.db")
	if err := os.WriteFile(backup, []byte("x"), 0o640); err != nil {
		t.Fatal(err)
	}
	// Chmod again: MkdirAll and WriteFile are subject to the process umask,
	// so the modes above are not guaranteed without an explicit chmod.
	for p, m := range map[string]os.FileMode{root: 0o755, sub: 0o755, dbFile: 0o644, backup: 0o640} {
		if err := os.Chmod(p, m); err != nil {
			t.Fatal(err)
		}
	}

	changed, err := Tighten(root)
	if err != nil {
		t.Fatalf("Tighten: %v", err)
	}
	if changed != 4 {
		t.Fatalf("changed = %d, want 4 (root, backups, app.db, the backup)", changed)
	}

	for _, p := range []string{root, sub, dbFile, backup} {
		info, err := os.Stat(p)
		if err != nil {
			t.Fatal(err)
		}
		if got := info.Mode().Perm() & 0o077; got != 0 {
			t.Errorf("%s: group/other bits still set: %#o", p, info.Mode().Perm())
		}
	}
	// Owner bits must survive, otherwise the server locks itself out.
	info, err := os.Stat(dbFile)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("app.db = %#o, want 0600", info.Mode().Perm())
	}
	info, err = os.Stat(root)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o700 {
		t.Errorf("data dir = %#o, want 0700", info.Mode().Perm())
	}
}

func TestTightenIsIdempotentAndNeverWidens(t *testing.T) {
	root := t.TempDir()
	strict := filepath.Join(root, "strict.db")
	if err := os.WriteFile(strict, []byte("x"), 0o400); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(strict, 0o400); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(root, 0o700); err != nil {
		t.Fatal(err)
	}

	changed, err := Tighten(root)
	if err != nil {
		t.Fatalf("Tighten: %v", err)
	}
	if changed != 0 {
		t.Fatalf("changed = %d on an already strict tree, want 0", changed)
	}
	info, err := os.Stat(strict)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o400 {
		t.Errorf("a stricter mode chosen by the operator was modified: %#o, want 0400", info.Mode().Perm())
	}
}

func TestTightenMissingDirReturnsError(t *testing.T) {
	changed, err := Tighten(filepath.Join(t.TempDir(), "nope"))
	if err == nil {
		t.Fatal("want an error for a missing directory")
	}
	if changed != 0 {
		t.Fatalf("changed = %d, want 0", changed)
	}
}
