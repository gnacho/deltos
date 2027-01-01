// Package api ports the base of server/src/app.ts (phase 1): wide event,
// security headers, body limit, auth middleware, demo read-only, CSRF,
// mutation rate limit, auth endpoints, version, health, statics + SPA
// fallback and the single error envelope. Phase 2 adds the domain/task/HA
// routes (domain.go, tasks.go, ha.go), the SSE hub, idempotency and uploads.
package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"

	"github.com/gnacho/deltos/server-go/internal/auth"
	"github.com/gnacho/deltos/server-go/internal/db"
	"github.com/gnacho/deltos/server-go/internal/errors"
	"github.com/gnacho/deltos/server-go/internal/idempotency"
	"github.com/gnacho/deltos/server-go/internal/ids"
	"github.com/gnacho/deltos/server-go/internal/logger"
	"github.com/gnacho/deltos/server-go/internal/push"
	"github.com/gnacho/deltos/server-go/internal/ratelimit"
	"github.com/gnacho/deltos/server-go/internal/sse"
	"github.com/gnacho/deltos/server-go/internal/update"
)

var log = logger.L().Child(map[string]any{"component": "api"})

// Config is what the server needs from the validated configuration
// (AppConfig in app.ts).
type Config struct {
	CookieSecure  bool
	MaxUploadMB   int
	MaxSSEClients int
	StaticDir     string
	UploadsDir    string
	DataDir       string
	Version       string
	Build         string
	TrustedProxy  string
	Push          *push.Service
	Update        update.Config
}

// Server is the HTTP application (equivalent of createApp context).
type Server struct {
	Auth           *auth.Service
	Prod           *db.DB
	Demo           *db.DB
	Cfg            Config
	Hub            *sse.Hub
	Push           *push.Service
	UploadsDir     string
	MaxUploadBytes int64
	started        time.Time
	router         chi.Router
}

// New builds the application router. Route registration order mirrors app.ts.
func New(a *auth.Service, prod, demo *db.DB, cfg Config) *Server {
	maxSSE := cfg.MaxSSEClients
	if maxSSE <= 0 {
		maxSSE = 20
	}
	uploadsDir := cfg.UploadsDir
	if uploadsDir == "" {
		uploadsDir = filepath.Join(cfg.StaticDir, "uploads")
	}
	s := &Server{
		Auth:           a,
		Prod:           prod,
		Demo:           demo,
		Cfg:            cfg,
		Hub:            sse.NewHub(maxSSE),
		Push:           cfg.Push,
		UploadsDir:     uploadsDir,
		MaxUploadBytes: int64(cfg.MaxUploadMB) * 1024 * 1024,
		started:        time.Now(),
	}
	maxBody := int64(cfg.MaxUploadMB)*1024*1024 + 1024*1024

	r := chi.NewRouter()

	// Wide event: one JSON line per request at the end (log-ops). Excludes
	// /health and /api/events (SSE).
	r.Use(s.wideEvent)

	// Security headers (same-origin SPA: closed CSP).
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			h := w.Header()
			h.Set("X-Content-Type-Options", "nosniff")
			h.Set("X-Frame-Options", "DENY")
			h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
			h.Set("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
			if cfg.CookieSecure {
				h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
			}
			// frame-ancestors is what actually protects against clickjacking
			// here: X-Frame-Options above says DENY, but a reverse proxy may
			// rewrite it (the home deployment sits behind one that forces
			// SAMEORIGIN on every route), while the CSP goes through
			// untouched. base-uri and form-action close the two directives
			// that default-src does not cover (issue #406).
			h.Set("Content-Security-Policy",
				"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "+
					"img-src 'self' data: blob:; connect-src 'self' https://api.github.com; "+
					"frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'")
			next.ServeHTTP(w, req)
		})
	})

	// Panic recovery: a bug in a handler is a 500 INTERNAL_ERROR envelope,
	// never a dropped connection.
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			defer func() {
				if rec := recover(); rec != nil {
					log.Error("panic_recovered", "path", req.URL.Path, "panic", fmt.Sprint(rec))
					errors.Write(w, errors.New(http.StatusInternalServerError, errors.InternalError))
				}
			}()
			next.ServeHTTP(w, req)
		})
	})

	// /api group: body limit, auth, demo read-only, CSRF, rate limit,
	// idempotency. Routes are registered with full /api/ paths (Group shares
	// the parent tree without stripping a prefix).
	r.Group(func(api chi.Router) {
		ar := rtr{api}
		ar.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				if req.ContentLength > maxBody {
					errors.Write(w, errors.New(http.StatusRequestEntityTooLarge, errors.PayloadTooLarge))
					return
				}
				req.Body = http.MaxBytesReader(w, req.Body, maxBody)
				next.ServeHTTP(w, req)
			})
		})
		ar.Use(a.RequireAuth)
		ar.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				switch req.Method {
				case http.MethodGet, http.MethodHead, http.MethodOptions:
					next.ServeHTTP(w, req)
					return
				}
				if !auth.DemoFrom(req) {
					next.ServeHTTP(w, req)
					return
				}
				errors.Write(w, errors.New(http.StatusForbidden, errors.DemoReadOnly))
			})
		})
		ar.Use(csrf(a))
		ar.Use(ratelimit.Middleware(func(req *http.Request) string {
			if u := auth.UserFrom(req); u != nil {
				return u.ID
			}
			return ""
		}))
		ar.Use(idempotency.Middleware())

		// --- Auth endpoints (phase 1 scope; MethodFunc() keeps them out of the
		// routes-parity comparison, which only covers the domain + HA files) ---
		ar.MethodFunc(http.MethodPost, "/api/auth/login", s.handleLogin)
		ar.MethodFunc(http.MethodPost, "/api/auth/logout", s.handleLogout)
		ar.MethodFunc(http.MethodGet, "/api/auth/me", s.handleMe)
		ar.MethodFunc(http.MethodPost, "/api/auth/register", s.handleRegister)
		ar.MethodFunc(http.MethodPut, "/api/auth/profile", s.handleProfile)
		ar.MethodFunc(http.MethodPut, "/api/auth/password", s.handlePassword)
		ar.MethodFunc(http.MethodPost, "/api/auth/demo", s.handleDemoLogin)
		ar.MethodFunc(http.MethodPost, "/api/auth/recover", s.handleRecover)
		ar.MethodFunc(http.MethodGet, "/api/version", s.handleVersion)
		ar.MethodFunc(http.MethodGet, "/api/events", s.handleEvents)

		// --- Self-update (admin) ---
		s.registerUpdateRoutes(&ar)

		// --- Phase 2 domain routes ---
		s.registerDomainRoutes(&ar)
		s.registerTaskRoutes(&ar)
		s.registerHaRoutes(&ar)

		// --- Phase 3: expenses + invites ---
		s.registerExpenseRoutes(&ar)
		s.registerInviteRoutes(&ar)

		// --- Phase 4: decisions + gamification ---
		s.registerDecisionRoutes(&ar)
		s.registerGamificationRoutes(&ar)

		// --- Phase 6: Web Push ---
		s.registerPushRoutes(&ar)
	})

	// Unmatched /api routes are 404 NOT_FOUND (never the SPA fallback). chi
	// answers 405 for known paths with a wrong method (GET /api/projects);
	// the Node (Hono) answers the same 404 envelope, so both handlers are the
	// same for parity.
	r.NotFound(func(w http.ResponseWriter, req *http.Request) {
		if s.serveStaticFile(w, req) {
			return
		}
		if strings.HasPrefix(req.URL.Path, "/api/") || strings.HasPrefix(req.URL.Path, "/assets/") {
			errors.Write(w, errors.New(http.StatusNotFound, errors.NotFound))
			return
		}
		s.serveIndex(w, req)
	})
	r.MethodNotAllowed(r.NotFoundHandler())

	// Health (outside /api, same as the Node server).
	r.MethodFunc(http.MethodGet, "/health", s.handleHealth)

	s.router = r
	return s
}

// ServeHTTP implements http.Handler.
func (s *Server) ServeHTTP(w http.ResponseWriter, req *http.Request) { s.router.ServeHTTP(w, req) }

func csrf(a *auth.Service) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			switch req.Method {
			case http.MethodGet, http.MethodHead, http.MethodOptions:
				next.ServeHTTP(w, req)
				return
			}
			if auth.UserFrom(req) == nil {
				next.ServeHTTP(w, req)
				return
			}
			res := a.ResolveSession(req)
			expected := ""
			if res != nil {
				expected = res.CSRFToken
			}
			given := req.Header.Get("X-Csrf-Token")
			if expected == "" || given == "" || expected != given {
				errors.Write(w, errors.New(http.StatusForbidden, errors.CSRFInvalid))
				return
			}
			next.ServeHTTP(w, req)
		})
	}
}

func (s *Server) wideEvent(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.URL.Path == "/health" || req.URL.Path == "/api/events" {
			next.ServeHTTP(w, req)
			return
		}
		// One id, generated here, logged and returned. Before #382 there were
		// two: chi's middleware.RequestID, which nothing read, and this one,
		// which never left the process. A user reporting an error could not be
		// matched to a log line. Deliberately NOT honouring an inbound
		// X-Request-Id: echoing client text into the log is an injection path,
		// and nothing in front of this needs the ids to agree.
		requestID := ids.New()
		w.Header().Set("X-Request-Id", requestID)

		start := time.Now()
		ww := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		defer func() {
			// The route TEMPLATE, not the path: /api/tasks/{id} is one log
			// series, /api/tasks/<uuid> is one per task, and carries ids that
			// were never meant to be kept. Only readable once routing has
			// happened, hence reading it here and not above.
			route := ""
			if rctx := chi.RouteContext(req.Context()); rctx != nil {
				route = rctx.RoutePattern()
			}
			// Statics and the SPA are served from r.NotFound, so chi leaves the
			// pattern empty: no route matched. A successful GET/HEAD there is
			// one line per asset and per navigation saying nothing but "a file
			// was served", which is most of the volume (#386). A 404 is >= 400
			// and still logged, as is anything non-GET reaching the fallback.
			if route == "" && ww.status < 400 &&
				(req.Method == http.MethodGet || req.Method == http.MethodHead) {
				return
			}

			userID := ""
			if u := auth.UserFrom(req); u != nil {
				userID = u.ID
			}
			kv := []any{
				"request_id", requestID,
				"method", req.Method,
				"route", route,
				"status", ww.status,
				"duration_ms", time.Since(start).Milliseconds(),
				"user_id_hash", logger.UserHash(userID),
			}
			if ww.errCode != "" {
				kv = append(kv, "error_code", ww.errCode)
			}
			// A 5xx that logs at info is a 5xx nobody is alerted on.
			if ww.status >= 500 {
				log.Error("request", kv...)
				return
			}
			log.Info("request", kv...)
		}()
		next.ServeHTTP(ww, req)
	})
}

type statusWriter struct {
	http.ResponseWriter
	status  int
	wrote   bool
	errCode string
}

// RecordErrorCode receives the domain code from errors.Write so the wide event
// can say WHICH error it was, not just that the status was 4xx.
func (w *statusWriter) RecordErrorCode(code string) { w.errCode = code }

func (w *statusWriter) WriteHeader(code int) {
	if !w.wrote {
		w.status = code
		w.wrote = true
	}
	w.ResponseWriter.WriteHeader(code)
}

// --- Handlers ----------------------------------------------------------------

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var body loginRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		validationFailed(w, []issue{{Path: []string{"body"}, Message: "invalid JSON"}})
		return
	}
	var issues []issue
	if utf8.RuneCountInString(body.Username) < 1 || utf8.RuneCountInString(body.Username) > 50 {
		issues = append(issues, issue{Path: []string{"username"}, Message: "username must be 1-50 characters"})
	}
	if len(body.Password) < 1 || len(body.Password) > 100 {
		issues = append(issues, issue{Path: []string{"password"}, Message: "password must be 1-100 characters"})
	}
	if len(issues) > 0 {
		validationFailed(w, issues)
		return
	}
	if auth.LoginRateLimited(s.Prod, r, s.Cfg.TrustedProxy, body.Username) {
		errors.Write(w, errors.New(http.StatusTooManyRequests, errors.AuthRateLimited))
		return
	}
	user, err := auth.VerifyLogin(s.Prod, body.Username, body.Password)
	if err != nil {
		errors.Write(w, errors.New(http.StatusInternalServerError, errors.InternalError))
		return
	}
	if user == nil {
		_ = auth.RegisterLoginFail(s.Prod, r, s.Cfg.TrustedProxy, body.Username)
		errors.Write(w, errors.New(http.StatusUnauthorized, errors.AuthInvalidCreds))
		return
	}
	_ = auth.LoginOK(s.Prod, r, s.Cfg.TrustedProxy, body.Username)
	if previous := s.Auth.ResolveSession(r); previous != nil {
		_ = auth.DestroySession(previous.DB, previous.SessionID)
	}
	sessionID, csrfToken, err := auth.CreateSession(s.Prod, user.ID, r.Header.Get("User-Agent"))
	if err != nil {
		errors.Write(w, errors.New(http.StatusInternalServerError, errors.InternalError))
		return
	}
	s.Auth.SetCookie(w, sessionID, auth.SessionTTL)
	writeJSON(w, http.StatusOK, map[string]any{"user": user, "demo": false, "csrfToken": csrfToken})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if res := s.Auth.ResolveSession(r); res != nil {
		_ = auth.DestroySession(res.DB, res.SessionID)
	}
	s.Auth.ClearCookie(w)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleProfile(w http.ResponseWriter, r *http.Request) {
	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		validationFailed(w, []issue{{Path: []string{"body"}, Message: "invalid JSON"}})
		return
	}
	var issues []issue
	updates := map[string]any{}

	if v, ok := body["display_name"]; ok {
		if v == nil {
			updates["display_name"] = nil
		} else if s, isStr := v.(string); isStr {
			trimmed := strings.TrimSpace(s)
			if len(trimmed) > 50 {
				issues = append(issues, issue{Path: []string{"display_name"}, Message: "max 50 characters"})
			} else if trimmed == "" {
				updates["display_name"] = nil
			} else {
				updates["display_name"] = trimmed
			}
		} else {
			issues = append(issues, issue{Path: []string{"display_name"}, Message: "string or null expected"})
		}
	}
	if v, ok := body["email"]; ok {
		if v == nil {
			updates["email"] = nil
		} else if s, isStr := v.(string); isStr {
			if len(s) > 120 {
				issues = append(issues, issue{Path: []string{"email"}, Message: "max 120 characters"})
			} else if !emailRe.MatchString(s) {
				issues = append(issues, issue{Path: []string{"email"}, Message: "invalid email"})
			} else {
				updates["email"] = s
			}
		} else {
			issues = append(issues, issue{Path: []string{"email"}, Message: "string or null expected"})
		}
	}
	if v, ok := body["phone"]; ok {
		if v == nil {
			updates["phone"] = nil
		} else if s, isStr := v.(string); isStr {
			if len(s) > 30 {
				issues = append(issues, issue{Path: []string{"phone"}, Message: "max 30 characters"})
			} else {
				updates["phone"] = s
			}
		} else {
			issues = append(issues, issue{Path: []string{"phone"}, Message: "string or null expected"})
		}
	}
	if v, ok := body["language"]; ok {
		s, isStr := v.(string)
		if !isStr || (s != "auto" && !push.IsSupportedLang(s)) {
			issues = append(issues, issue{Path: []string{"language"}, Message: "invalid language"})
		} else {
			updates["language"] = s
		}
	}
	if v, ok := body["color"]; ok {
		s, isStr := v.(string)
		if !isStr || len(s) < 2 || len(s) > 20 || !isLowerAlpha(s) {
			issues = append(issues, issue{Path: []string{"color"}, Message: "invalid color"})
		} else {
			updates["color"] = s
		}
	}
	if v, ok := body["expenses_enabled"]; ok {
		b, isBool := v.(bool)
		if !isBool {
			issues = append(issues, issue{Path: []string{"expenses_enabled"}, Message: "boolean expected"})
		} else {
			updates["expenses_enabled"] = b
		}
	}
	if v, ok := body["anti_slip_threshold"]; ok {
		f, isNum := v.(float64)
		if !isNum || f != float64(int64(f)) || f < 0 || f > 10 {
			issues = append(issues, issue{Path: []string{"anti_slip_threshold"}, Message: "integer 0-10 expected"})
		} else {
			updates["anti_slip_threshold"] = int64(f)
		}
	}
	if len(issues) > 0 {
		validationFailed(w, issues)
		return
	}

	user := auth.UserFrom(r)
	updated, err := auth.UpdateUser(auth.DBFrom(r), user.ID, updates)
	if err != nil {
		errors.Write(w, errors.New(http.StatusInternalServerError, errors.InternalError))
		return
	}
	if updated == nil {
		errors.Write(w, errors.New(http.StatusBadRequest, errors.BadRequest))
		return
	}
	s.Hub.Broadcast("users")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "user": updated})
}

var emailRe = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)

type passwordRequest struct {
	Current string `json:"current"`
	Next    string `json:"next"`
}

func (s *Server) handlePassword(w http.ResponseWriter, r *http.Request) {
	var body passwordRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		validationFailed(w, []issue{{Path: []string{"body"}, Message: "invalid JSON"}})
		return
	}
	var issues []issue
	if len(body.Current) < 1 {
		issues = append(issues, issue{Path: []string{"current"}, Message: "indica la contraseña actual"})
	}
	if len(body.Next) < 10 || len(body.Next) > maxPasswordBytes {
		issues = append(issues, issue{Path: []string{"next"}, Message: "la nueva contraseña debe tener al menos 10 caracteres y como máximo 72 bytes"})
	}
	if len(issues) > 0 {
		validationFailed(w, issues)
		return
	}
	user := auth.UserFrom(r)
	res, err := auth.ChangePassword(auth.DBFrom(r), user.ID, body.Current, body.Next)
	if err != nil {
		errors.Write(w, errors.New(http.StatusInternalServerError, errors.InternalError))
		return
	}
	switch res {
	case "wrong-current":
		errors.Write(w, errors.New(http.StatusBadRequest, errors.AuthWrongPassword))
		return
	case "ok":
		// Invalidate every other session of the user; the current one survives.
		if err := auth.DestroyOtherSessions(auth.DBFrom(r), user.ID, auth.SessionIDFrom(r)); err != nil {
			errors.Write(w, errors.New(http.StatusInternalServerError, errors.InternalError))
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	default:
		errors.Write(w, errors.New(http.StatusInternalServerError, errors.InternalError))
	}
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	csrfToken := any(nil)
	if res := s.Auth.ResolveSession(r); res != nil {
		csrfToken = res.CSRFToken
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user":      auth.UserFrom(r),
		"demo":      auth.DemoFrom(r),
		"csrfToken": csrfToken,
	})
}

type registerRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Color    string `json:"color"`
	Language string `json:"language"`
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFrom(r)
	if user == nil || user.Role != "admin" {
		errors.Write(w, errors.New(http.StatusForbidden, errors.AuthForbidden))
		return
	}
	var body registerRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		validationFailed(w, []issue{{Path: []string{"body"}, Message: "invalid JSON"}})
		return
	}
	var issues []issue
	if utf8.RuneCountInString(body.Username) < 1 || utf8.RuneCountInString(body.Username) > 50 {
		issues = append(issues, issue{Path: []string{"username"}, Message: "username must be 1-50 characters"})
	}
	if len(body.Password) < 10 || len(body.Password) > maxPasswordBytes {
		issues = append(issues, issue{Path: []string{"password"}, Message: "la contraseña debe tener al menos 10 caracteres y como máximo 72 bytes"})
	}
	color := body.Color
	if color == "" {
		color = "slate"
	}
	if len(color) < 2 || len(color) > 20 || !isLowerAlpha(color) {
		issues = append(issues, issue{Path: []string{"color"}, Message: "invalid color"})
	}
	language := body.Language
	if language == "" {
		language = "auto"
	}
	if language != "auto" && !push.IsSupportedLang(language) {
		issues = append(issues, issue{Path: []string{"language"}, Message: "invalid language"})
	}
	if len(issues) > 0 {
		validationFailed(w, issues)
		return
	}
	created, err := auth.RegisterUser(s.Prod, body.Username, body.Password, color, language, "user")
	if err != nil {
		errors.Write(w, errors.New(http.StatusInternalServerError, errors.InternalError))
		return
	}
	if created == nil {
		errors.Write(w, errors.New(http.StatusConflict, errors.UserAlreadyExists))
		return
	}
	_ = s.Prod.EnsureUserInInbox(created.ID)
	s.Hub.Broadcast("users")
	w.Header().Set("Location", "/api/users/"+created.ID)
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "user": created})
}

func isLowerAlpha(s string) bool {
	for _, c := range s {
		if c < 'a' || c > 'z' {
			return false
		}
	}
	return true
}

type issue struct {
	Path    []string `json:"path"`
	Message string   `json:"message"`
}

func validationFailed(w http.ResponseWriter, issues []issue) {
	e := errors.New(http.StatusUnprocessableEntity, errors.ValidationFailed).WithDetails(map[string]any{"issues": issues})
	errors.Write(w, e)
}

func (s *Server) handleVersion(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"version": s.Cfg.Version,
		"build":   s.Cfg.Build,
		"node":    strings.TrimPrefix(runtime.Version(), "go"),
		"uptime":  time.Since(s.started).Seconds(),
	})
}

// handleEvents is the SSE stream (GET /api/events): named events with a
// monotonic id, resync on missed events and a 20s heartbeat.
func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		internalErr(w)
		return
	}
	demo := auth.DemoFrom(r)
	if !s.Hub.Acquire(demo) {
		errors.Write(w, errors.New(http.StatusTooManyRequests, errors.SSETooManyClients))
		return
	}
	defer s.Hub.Release(demo)
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache")
	h.Set("Connection", "keep-alive")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()

	client := sse.NewHTTPClient(w, flusher)
	s.Hub.Add(client)
	// Remove first, so no new broadcast picks this client up, then Close,
	// which waits for any broadcast already writing and refuses later ones:
	// past this point the ResponseWriter is no longer ours to touch (#393).
	defer func() {
		s.Hub.Remove(client)
		client.Close()
	}()
	s.Hub.Hello(client)
	s.Hub.Resync(client, r.Header.Get("Last-Event-ID"))

	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-s.Hub.Done():
			// The server is shutting down. Returning here is what lets
			// http.Server.Shutdown finish instead of waiting out its whole
			// grace period on a stream that is open by design (#393).
			return
		case <-ticker.C:
			// Through the client, not straight to w: the heartbeat shares the
			// writer with every broadcast (#393).
			if err := client.Ping(); err != nil {
				return
			}
		}
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	dbOk := true
	if err := s.Prod.Ping(); err != nil {
		dbOk = false
	}
	if s.Demo != nil {
		if err := s.Demo.Ping(); err != nil {
			dbOk = false
		}
	}
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	status := "ok"
	dbState := "connected"
	if !dbOk {
		status = "degraded"
		dbState = "error"
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status": status,
		"uptime": time.Since(s.started).Seconds(),
		"memory": map[string]any{"rss": mem.Sys, "heap": mem.HeapAlloc},
		"db":     dbState,
	})
}

// --- Statics + SPA fallback ---------------------------------------------------

func (s *Server) serveStaticFile(w http.ResponseWriter, r *http.Request) bool {
	p := r.URL.Path
	if strings.Contains(p, "\x00") {
		return false
	}
	full := filepath.Join(s.Cfg.StaticDir, filepath.Clean("/"+p))
	info, err := os.Stat(full)
	if err != nil || info.IsDir() {
		return false
	}
	switch {
	case strings.HasPrefix(p, "/assets/"):
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	case p == "/sw.js":
		w.Header().Set("Cache-Control", "no-cache")
	}
	http.ServeFile(w, r, full)
	return true
}

func (s *Server) serveIndex(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Cache-Control", "no-cache")
	html, err := os.ReadFile(filepath.Join(s.Cfg.StaticDir, "index.html"))
	if err != nil {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte("<!doctype html><html lang=\"es\"><meta charset=\"utf-8\"><title>Deltos</title>" +
			"<body><h1>Deltos - API</h1><p>El frontend a&uacute;n no est&aacute; compilado (app/dist). " +
			"La API responde en /api/* y /health.</p></body></html>"))
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write(html)
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
