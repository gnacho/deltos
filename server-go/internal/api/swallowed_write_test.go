package api

import (
	"database/sql"
	"errors"
	"strings"
	"testing"
)

// queryerQueFalla wraps a querier and makes the n-th Exec fail, to check that a
// write which does not happen is not reported as a success.
type queryerQueFalla struct {
	querier
	fallaEn int // 1-based index of the Exec that fails
	execs   int
}

var errDisco = errors.New("disk I/O error")

func (q *queryerQueFalla) Exec(query string, args ...any) (sql.Result, error) {
	q.execs++
	if q.execs == q.fallaEn {
		return nil, errDisco
	}
	return q.querier.Exec(query, args...)
}

// Issue #395: writeShares threw away the error of its DELETE and of every
// INSERT. The DELETE drops the previous split and the INSERTs replace it, so a
// failure between the two left the expense with no participants: resolveStep
// then read an empty expense_shares, concluded nobody was pending and marked
// the expense "hecho". SQLite does not abort the transaction on a failed
// statement, so the Commit committed exactly that: settled, for money nobody
// paid.
func TestWriteSharesReportsAFailedInsert(t *testing.T) {
	_, _, prod := bootAPIServer(t)

	// Real rows, so the only failure in play is the injected one and not a
	// foreign key.
	for _, u := range []string{"u1", "u2"} {
		if _, err := prod.Exec(
			"INSERT INTO users (id, username, password_hash, color, language, role, created_at) VALUES (?, ?, 'x', 'slate', 'auto', 'user', 0)",
			u, "usuaria-"+u); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := prod.Exec(
		"INSERT INTO expenses (id, title, amount_cents, payer_id, spent_at, step, created_by, created_at, updated_at) VALUES ('gasto-1', 'Cena', 1000, 'u1', 0, 'nuevo', 'u1', 0, 0)"); err != nil {
		t.Fatal(err)
	}

	shares := []expenseShareIn{{UserID: "u1", ShareCents: 500}, {UserID: "u2", ShareCents: 500}}

	// The DELETE is Exec #1 and the two INSERTs are #2 and #3: failing the
	// second INSERT is the half-written split that used to pass as done.
	q := &queryerQueFalla{querier: prod, fallaEn: 3}
	if err := writeShares(q, "gasto-1", shares, nil); err == nil {
		t.Fatal("writeShares returned nil with a failed INSERT: the caller would commit a split that is not there")
	} else if !strings.Contains(err.Error(), "disk I/O") {
		t.Errorf("error = %v, want the underlying one", err)
	}

	// And the happy path still works through the same wrapper.
	q2 := &queryerQueFalla{querier: prod, fallaEn: 0}
	if err := writeShares(q2, "gasto-1", shares, nil); err != nil {
		t.Fatalf("writeShares with no failures: %v", err)
	}
	var n int
	if err := prod.QueryRow("SELECT COUNT(*) FROM expense_shares WHERE expense_id = 'gasto-1'").Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 2 {
		t.Errorf("rows written = %d, want 2", n)
	}
}

// Same for the gamification ledger: a granted point that was never written
// must not be reported back to the client as awarded.
func TestGrantVotePointsReportsAFailedInsert(t *testing.T) {
	_, _, prod := bootAPIServer(t)

	// Exec #1 is the INSERT of the ledger row (the two lookups are QueryRow).
	q := &queryerQueFalla{querier: prod, fallaEn: 1}
	pts, err := grantVotePoints(q, "dec-1", "u1")
	if err == nil {
		t.Fatal("grantVotePoints returned nil with a failed INSERT")
	}
	if pts != 0 {
		t.Errorf("points = %d on a failed write, want 0", pts)
	}
}
