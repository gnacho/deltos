package api

import (
	cryptorand "crypto/rand"
	"encoding/base64"
	"net"
	"net/http"
	"os"
	"path/filepath"

	"github.com/gnacho/deltos/server-go/internal/errors"
	"golang.org/x/crypto/bcrypt"
)

// RecoverTicketName is the file the operator creates inside DATA_DIR to
// authorise one password recovery. It lives in a 0700 directory owned by the
// service user, so creating it already proves either that ownership or root.
const RecoverTicketName = ".recover-ticket"

// consumeRecoverTicket reports whether a recovery was authorised, and removes
// the ticket so it cannot be replayed. A loopback connection alone is not a
// proof of ownership when other services share the host (issue #389): any
// local process can open a socket, but only the owner of DATA_DIR can put a
// file in it.
func (s *Server) consumeRecoverTicket() bool {
	if s.Cfg.DataDir == "" {
		return false
	}
	path := filepath.Join(s.Cfg.DataDir, RecoverTicketName)
	// Lstat, not Stat: a symlink is not a ticket, whoever planted it.
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	// Removed before the reset, so a crash halfway cannot leave a reusable
	// ticket behind.
	return os.Remove(path) == nil
}

// handleRecover is the emergency password kit: reachable ONLY from a direct
// localhost connection (127.0.0.1/::1) AND only when the operator has created
// the recovery ticket in DATA_DIR. It resets the oldest admin password to a
// random temporary one, returned once in the response. The Node server has no
// such endpoint: this is ported from the Helios pattern as an operational
// safety net (documented in the phase digest).
func (s *Server) handleRecover(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("X-Forwarded-For") != "" || r.Header.Get("X-Real-IP") != "" {
		errors.Write(w, errors.New(http.StatusForbidden, errors.AuthForbidden))
		return
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if host != "127.0.0.1" && host != "::1" {
		errors.Write(w, errors.New(http.StatusForbidden, errors.AuthForbidden))
		return
	}
	if !s.consumeRecoverTicket() {
		log.Warn("admin_recover_denied", "reason", "recovery ticket missing in data dir")
		errors.Write(w, errors.New(http.StatusForbidden, errors.AuthForbidden))
		return
	}

	// The oldest admin is the one the audit entry is attributed to, and the
	// one whose account is enough to recover: an admin can reset any other
	// user from PUT /api/users/:id/password. Resetting every admin at once
	// was a wider blast radius than recovery needs.
	var actor, username string
	if err := s.Prod.QueryRow(
		"SELECT id, username FROM users WHERE role = 'admin' ORDER BY created_at LIMIT 1",
	).Scan(&actor, &username); err != nil || actor == "" {
		log.Warn("admin_recover_denied", "reason", "no admin user to recover")
		errors.Write(w, errors.New(http.StatusNotFound, errors.NotFound))
		return
	}

	raw := make([]byte, 12)
	if _, err := cryptorand.Read(raw); err != nil {
		internalErr(w)
		return
	}
	temp := base64.RawURLEncoding.EncodeToString(raw)
	hash, err := bcrypt.GenerateFromPassword([]byte(temp), 10)
	if err != nil {
		internalErr(w)
		return
	}
	if _, err := s.Prod.Exec("UPDATE users SET password_hash = ? WHERE id = ?", string(hash), actor); err != nil {
		internalErr(w)
		return
	}
	// Every session of the recovered account is dropped: whoever held the old
	// password keeps a valid cookie otherwise.
	if _, err := s.Prod.Exec("DELETE FROM sessions WHERE user_id = ?", actor); err != nil {
		log.Error("admin_recover_sessions", "error", err.Error())
	}
	auditLog(s.Prod, actor, "admin_recover", "system", nil, map[string]any{})
	log.Info("admin_recover", "reason", "temporary password reset from localhost with ticket")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "username": username, "tempPassword": temp})
}
