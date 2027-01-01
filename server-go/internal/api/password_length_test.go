package api

import (
	"net/http"
	"strings"
	"testing"
)

// bcrypt takes at most 72 bytes, so a longer password is a validation error.
func TestPasswordLongerThanBcryptLimit(t *testing.T) {
	ts, _, _ := bootAPI(t)
	admin := loginAdmin(t, ts)
	userID := myID(t, ts, createUserSession(t, ts, admin, "ana"))
	create := func(name, pw string) int {
		res, _ := doReq(t, ts, http.MethodPost, "/api/users",
			map[string]any{"username": name, "password": pw, "color": "slate", "role": "user"}, admin.headers())
		return res.StatusCode
	}
	if got := create("largo", strings.Repeat("a", 73)); got != 422 {
		t.Errorf("create with 73 bytes = %d, want 422", got)
	}
	if got := create("tildes", strings.Repeat("ñ", 37)); got != 422 {
		t.Errorf("create with 37 two-byte characters = %d, want 422", got)
	}
	if got := create("justo", strings.Repeat("a", 72)); got != 201 {
		t.Errorf("create with 72 bytes = %d, want 201", got)
	}
	long := strings.Repeat("a", 73)
	if res, _ := doReq(t, ts, http.MethodPut, "/api/users/"+userID+"/password", map[string]any{"password": long}, admin.headers()); res.StatusCode != 422 {
		t.Errorf("reset = %d, want 422", res.StatusCode)
	}
	if res, _ := doReq(t, ts, http.MethodPut, "/api/auth/password", map[string]any{"current": testAdminPass, "next": long}, admin.headers()); res.StatusCode != 422 {
		t.Errorf("change = %d, want 422", res.StatusCode)
	}
}
