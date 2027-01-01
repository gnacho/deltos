package api

import (
	"net/http"
	"testing"
)

func TestCreateProjectWithMembers(t *testing.T) {
	ts, prod, _ := bootAPI(t)
	admin := loginAdmin(t, ts)
	memberID := myID(t, ts, createUserSession(t, ts, admin, "ana"))

	res, b := doReq(t, ts, http.MethodPost, "/api/projects", map[string]any{
		"name": "Casa", "member_ids": []string{memberID, "unknown-id"},
	}, admin.headers())
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("create = %d %s, want 201", res.StatusCode, b)
	}
	id := decodeMap(t, b)["project"].(map[string]any)["id"].(string)
	var role string
	if err := prod.QueryRow("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?", id, memberID).Scan(&role); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := prod.QueryRow("SELECT COUNT(*) FROM project_members WHERE project_id = ?", id).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if role != "member" || n != 2 {
		t.Fatalf("role = %q members = %d, want member and 2", role, n)
	}
}
