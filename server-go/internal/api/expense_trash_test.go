package api

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

// The expense trash follows the rule of the normal delete: only the creator
// restores or purges an expense, and emptying touches only their own.
func TestExpenseTrashOwnership(t *testing.T) {
	ts, prod, dir := bootAPI(t)
	if err := prod.KVSet("plugin_expenses_enabled", "1"); err != nil {
		t.Fatal(err)
	}
	admin := loginAdmin(t, ts)
	owner := createUserSession(t, ts, admin, "owner")
	other := createUserSession(t, ts, admin, "other")

	trashed := func(s session) string {
		id := createExpenseReq(t, ts, s, nil)["id"].(string)
		if res, b := uploadExpenseAttachment(t, ts, s, id, "recibo.txt", "text/plain", []byte("recibo")); res.StatusCode != 201 {
			t.Fatalf("upload: %d %s", res.StatusCode, b)
		}
		if res, b := doReq(t, ts, http.MethodDelete, "/api/expenses/"+id, nil, s.headers()); res.StatusCode != 204 {
			t.Fatalf("delete: %d %s", res.StatusCode, b)
		}
		return id
	}
	exists := func(id string) bool {
		var n int
		if err := prod.QueryRow("SELECT COUNT(*) FROM expenses WHERE id = ?", id).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n == 1
	}
	files := func() int {
		entries, err := os.ReadDir(filepath.Join(dir, "uploads"))
		if err != nil {
			t.Fatal(err)
		}
		return len(entries)
	}

	id := trashed(owner)
	for name, s := range map[string]session{"member": other, "admin": admin} {
		if res, _ := doReq(t, ts, http.MethodPost, "/api/trash/expense/"+id+"/restore", nil, s.headers()); res.StatusCode != http.StatusForbidden {
			t.Errorf("%s restore = %d, want 403", name, res.StatusCode)
		}
		if res, _ := doReq(t, ts, http.MethodDelete, "/api/trash/expense/"+id, nil, s.headers()); res.StatusCode != http.StatusForbidden {
			t.Errorf("%s purge = %d, want 403", name, res.StatusCode)
		}
	}
	if !exists(id) {
		t.Fatal("the expense was purged by someone else")
	}

	otherID := trashed(other)
	if res, _ := doReq(t, ts, http.MethodDelete, "/api/trash/expenses", nil, other.headers()); res.StatusCode != 204 {
		t.Fatalf("empty = %d", res.StatusCode)
	}
	if exists(otherID) {
		t.Error("emptying must purge the user's own expenses")
	}
	if !exists(id) {
		t.Error("emptying must keep the expenses of other users")
	}
	if n := files(); n != 1 {
		t.Errorf("files after emptying = %d, want 1", n)
	}

	if res, _ := doReq(t, ts, http.MethodDelete, "/api/trash/expense/"+id, nil, owner.headers()); res.StatusCode != 204 {
		t.Fatalf("owner purge = %d", res.StatusCode)
	}
	if n := files(); n != 0 {
		t.Errorf("files after purging = %d, want 0", n)
	}
}

func TestInviteClosedWhileExpenseInTrash(t *testing.T) {
	ts, prod := bootExp(t)
	s := loginAdmin(t, ts)
	id := createExpenseReq(t, ts, s, nil)["id"].(string)
	const token = "guest-token"
	if _, err := prod.Exec(
		"INSERT INTO expense_invites (id, expense_id, token_hash, invite_name, share_cents, created_at) VALUES ('i1', ?, ?, 'Ana', 3000, 0)",
		id, sha256Hex(token)); err != nil {
		t.Fatal(err)
	}
	if res, _ := doReq(t, ts, http.MethodDelete, "/api/expenses/"+id, nil, s.headers()); res.StatusCode != 204 {
		t.Fatalf("delete = %d", res.StatusCode)
	}
	if res, b := doReq(t, ts, http.MethodPost, "/api/invite/"+token+"/comments", map[string]any{"body": "hola"}, nil); res.StatusCode != 404 {
		t.Errorf("comment = %d %s, want 404", res.StatusCode, b)
	}
	if res, b := doReq(t, ts, http.MethodPut, "/api/invite/"+token+"/pay", map[string]any{}, nil); res.StatusCode != 404 {
		t.Errorf("pay = %d %s, want 404", res.StatusCode, b)
	}
}
