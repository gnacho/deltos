package db

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

// Issue #394: the pool is capped at a single connection (SetMaxOpenConns(1)),
// so a transaction that is neither committed nor rolled back holds the only
// connection forever and every later query, /health included, blocks.
//
// Error branches do roll back, 105 of them. The gap was the panic path, which
// now cannot happen because every Begin is followed by a deferred Rollback.
func TestPanicInTransactionDoesNotLeakTheConnection(t *testing.T) {
	d, err := Open(filepath.Join(t.TempDir(), "app.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()

	// A handler doing its work and panicking halfway, as a nil map write or an
	// out-of-range index would.
	func() {
		defer func() { _ = recover() }()
		tx, err := d.Begin()
		if err != nil {
			t.Error(err)
			return
		}
		defer func() { _ = tx.Rollback() }()
		if _, err := tx.Exec("INSERT INTO kv (key, value) VALUES ('panic-probe', '1')"); err != nil {
			t.Error(err)
			return
		}
		panic("boom in the middle of a transaction")
	}()

	// The connection must be back. The timeout is the assertion: without the
	// deferred rollback this blocks until the context expires.
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	var n int
	if err := d.QueryRowContext(ctx, "SELECT COUNT(*) FROM kv").Scan(&n); err != nil {
		t.Fatalf("the pool is still held by the abandoned transaction: %v", err)
	}
	// And the work was undone, not half-committed.
	var probes int
	if err := d.QueryRowContext(ctx,
		"SELECT COUNT(*) FROM kv WHERE key = 'panic-probe'").Scan(&probes); err != nil {
		t.Fatal(err)
	}
	if probes != 0 {
		t.Errorf("the aborted transaction left %d rows behind", probes)
	}
}

// The negative case, kept so the mechanism is documented rather than assumed:
// an abandoned transaction really does block everything else.
func TestAbandonedTransactionBlocksTheWholeDatabase(t *testing.T) {
	d, err := Open(filepath.Join(t.TempDir(), "app.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()

	func() {
		defer func() { _ = recover() }()
		tx, err := d.Begin()
		if err != nil {
			t.Error(err)
			return
		}
		// No deferred rollback on purpose: this is the old shape.
		if _, err := tx.Exec("INSERT INTO kv (key, value) VALUES ('leak-probe', '1')"); err != nil {
			t.Error(err)
			return
		}
		panic("boom with no rollback")
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 700*time.Millisecond)
	defer cancel()
	var n int
	err = d.QueryRowContext(ctx, "SELECT COUNT(*) FROM kv").Scan(&n)
	if err == nil {
		t.Fatal("expected the query to block on the leaked connection; if this " +
			"ever passes, the single-connection pool assumption has changed and " +
			"the deferred rollbacks need revisiting")
	}
	if ctx.Err() == nil {
		t.Fatalf("expected a context deadline, got %v", err)
	}
}
