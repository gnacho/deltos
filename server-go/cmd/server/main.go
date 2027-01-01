// Command server is the Deltos Go entrypoint (port of server/src/index.ts,
// phase 1 scope: config, databases, bootstrap admin, inbox, auto-archive,
// HTTP server, hourly maintenance, graceful shutdown). Demo seed, push,
// digest and update arrive in phases 5-6.
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"github.com/gnacho/deltos/server-go/internal/api"
	"github.com/gnacho/deltos/server-go/internal/auth"
	"github.com/gnacho/deltos/server-go/internal/backup"
	"github.com/gnacho/deltos/server-go/internal/config"
	"github.com/gnacho/deltos/server-go/internal/db"
	demopkg "github.com/gnacho/deltos/server-go/internal/demo"
	"github.com/gnacho/deltos/server-go/internal/digest"
	"github.com/gnacho/deltos/server-go/internal/fsperm"
	"github.com/gnacho/deltos/server-go/internal/logger"
	"github.com/gnacho/deltos/server-go/internal/push"
	"github.com/gnacho/deltos/server-go/internal/update"
	"github.com/gnacho/deltos/server-go/internal/version"
)

var log = logger.L().Child(map[string]any{"component": "server"})

func main() {
	// Subcomando `deltos-go backup [dataDir]`: lo invoca el timer de systemd
	// (deploy/deltos-backup.sh). Va en el MISMO binario que el servicio a
	// propósito. Antes era un cmd/backup-cli aparte que nunca llegó a
	// compilarse ni a empaquetarse, así que el timer llevaba desde el swap a Go
	// fallando contra el CLI de Node que ya no existe (#380). Un solo artefacto
	// no se puede desincronizar del script que lo llama.
	if len(os.Args) > 1 && os.Args[1] == "backup" {
		if err := runBackup(os.Args[2:]); err != nil {
			fmt.Fprintf(os.Stderr, "backup: %v\n", err)
			os.Exit(1)
		}
		return
	}
	if err := run(); err != nil {
		log.Error("fatal", "error", err.Error())
		os.Exit(1)
	}
}

// runBackup hace una copia consistente por la API online de SQLite, igual que
// el botón de Ajustes. Abre la base SIN migraciones, para no competir nunca con
// el servidor que está sirviendo.
func runBackup(args []string) error {
	dataDir := ""
	if len(args) > 0 {
		dataDir = args[0]
	}
	if dataDir == "" {
		dataDir = os.Getenv("DATA_DIR")
	}
	if dataDir == "" {
		return errors.New("falta dataDir (argumento o DATA_DIR)")
	}

	d, err := db.Open(filepath.Join(dataDir, "app.db"))
	if err != nil {
		return err
	}
	res := backup.ExecBackup(d, dataDir)
	_ = d.Close()

	if !res.OK {
		return errors.New(res.Error)
	}
	fmt.Printf("backup: %s (%d bytes)\n", res.Path, res.Size)
	return nil
}

func run() error {
	cfg, err := config.LoadFromEnv()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(cfg.DataDir, 0o700); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Join(cfg.DataDir, "uploads"), 0o700); err != nil {
		return err
	}
	// Issue #402: with TRUSTED_PROXY unset, ClientIP falls back to the peer
	// address, which behind a reverse proxy is the proxy itself for every
	// remote client. The consequence is worth naming, because the variable
	// reads like optional hardening: without it the app cannot tell its users
	// apart by address, so per-client limits all collapse into one bucket.
	if cfg.Production && cfg.TrustedProxy == "" {
		log.Warn("trusted_proxy_unset",
			"consequence", "every remote client is seen as the proxy address; per-client rate limits share one bucket",
			"fix", "set TRUSTED_PROXY to the address of the reverse proxy")
	}
	// Self-heal for installations created before #390: older versions made
	// the data dir 0755 and the database, backups and attachments 0644, so
	// any other local user could read password hashes, sessions, CSRF tokens
	// and push keys. Never widens permissions, only narrows them.
	if n, err := fsperm.Tighten(cfg.DataDir); err != nil {
		log.Warn("data_dir_perms_partial", "changed", n, "error", err.Error())
	} else if n > 0 {
		log.Info("data_dir_perms_tightened", "changed", n)
	}

	// Two separate databases: demo data NEVER mixes with production.
	prod, err := db.Open(filepath.Join(cfg.DataDir, "app.db"))
	if err != nil {
		return err
	}
	defer prod.Close()
	demo, err := db.Open(filepath.Join(cfg.DataDir, "app_demo.db"))
	if err != nil {
		return err
	}
	defer demo.Close()

	// demo_enabled=1 by default: only controls whether the "Enter as demo"
	// button shows on the login screen (the demo DB is read-only anyway).
	if prod.KVGet("demo_enabled", "") == "" {
		if err := prod.KVSet("demo_enabled", "1"); err != nil {
			return err
		}
	}

	secret := auth.GetSecret(prod, cfg.SessionSecret)
	if _, err := auth.EnsureBootstrapAdmin(prod, cfg.AuthUser, cfg.AuthPass); err != nil {
		return err
	}
	// "Sin proyecto" tray: created once users exist (all of them members).
	if _, err := prod.EnsureInbox(); err != nil {
		return err
	}
	if _, err := demo.EnsureInbox(); err != nil {
		return err
	}
	// Demo seed (idempotent: only when the demo DB is empty).
	demopkg.SeedDemo(demo, filepath.Join(cfg.DataDir, "uploads"))

	// Web Push: active only when the 3 VAPID values are present (otherwise the
	// app boots fine and push stays dormant, see internal/push).
	pushSvc := push.New(cfg.VAPIDPublicKey, cfg.VAPIDPrivateKey, cfg.VAPIDSubject)

	// Auto-archive tasks/expenses done more than N days ago (boot + hourly).
	for _, d := range []*db.DB{prod, demo} {
		if _, err := d.ArchiveStaleDoneTasks(); err != nil {
			log.Error("auto_archive_failed", "db", "tasks", "error", err.Error())
		}
		if _, err := d.ArchiveStaleDoneExpenses(); err != nil {
			log.Error("auto_archive_failed", "db", "expenses", "error", err.Error())
		}
	}

	build := os.Getenv("BUILD_SHA")
	if build == "" {
		build = version.Version
	}
	srv := api.New(&auth.Service{
		Prod: prod, Demo: demo, Secret: secret, CookieSecure: cfg.CookieSecure,
	}, prod, demo, api.Config{
		CookieSecure:  cfg.CookieSecure,
		MaxUploadMB:   cfg.MaxUploadMB,
		MaxSSEClients: cfg.MaxSSEClients,
		StaticDir:     cfg.StaticDir,
		UploadsDir:    filepath.Join(cfg.DataDir, "uploads"),
		DataDir:       cfg.DataDir,
		Version:       version.Version,
		Build:         build,
		TrustedProxy:  cfg.TrustedProxy,
		Push:          pushSvc,
		Update:        update.DefaultConfig(),
	})

	// Daily due digest at 09:00 local (Europe/Madrid), delivered through the
	// Web Push sender (server/src/push.ts notifyUsers).
	delivery := digest.DeliveryFunc(func(userID string, counts digest.Counts, opts digest.Options) error {
		pushSvc.NotifyUsers(prod, []string{userID}, "vencimiento", map[string]any{
			"vencidas": counts.Vencidas,
			"hoy":      counts.Hoy,
			"pronto":   counts.Pronto,
			"total":    counts.Total,
		}, push.Options{Demo: opts.Demo, Severity: push.Severity(opts.Severity), URL: opts.URL})
		return nil
	})
	digest.ScheduleDigestVencimiento(prod, delivery, false)

	httpServer := &http.Server{
		Addr:              cfg.BindHost + ":" + strconv.Itoa(cfg.Port),
		Handler:           srv,
		ReadHeaderTimeout: 10 * time.Second,
	}
	go func() {
		log.Info("server_listening", "port", cfg.Port, "bind_host", cfg.BindHost,
			"data_dir", cfg.DataDir, "static_dir", cfg.StaticDir)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("listen_failed", "error", err.Error())
			os.Exit(1)
		}
	}()

	// Hourly maintenance: WAL truncate checkpoint, session/trash purge and
	// auto-archive (SSE notifications join in phase 2).
	stop := make(chan struct{})
	go func() {
		t := time.NewTicker(time.Hour)
		defer t.Stop()
		for {
			select {
			case <-t.C:
				prod.HourlyMaintenance("prod", srv.UploadsDir)
				demo.HourlyMaintenance("demo", srv.UploadsDir)
				// The production error is logged like its three siblings
				// below. It used to be discarded by `err == nil && n > 0`,
				// which is the one branch where auto-archiving could start
				// failing with no trace in the log (#395).
				if n, err := prod.ArchiveStaleDoneTasks(); err != nil {
					log.Error("hourly_maintenance_failed", "db", "prod", "error", err.Error())
				} else if n > 0 {
					// Auto-archive changed the board: notify SSE clients.
					srv.Hub.Broadcast("tasks")
				}
				if _, err := demo.ArchiveStaleDoneTasks(); err != nil {
					log.Error("hourly_maintenance_failed", "error", err.Error())
				}
				if _, err := prod.ArchiveStaleDoneExpenses(); err != nil {
					log.Error("hourly_maintenance_failed", "error", err.Error())
				}
				if _, err := demo.ArchiveStaleDoneExpenses(); err != nil {
					log.Error("hourly_maintenance_failed", "error", err.Error())
				}
				// Consolidate the quiet-hours notification queue (one summary per
				// user+tipo) now that the window may have ended.
				pushSvc.FlushNotificationQueue(prod, false)
			case <-stop:
				return
			}
		}
	}()

	// Graceful shutdown (SIGTERM/SIGINT).
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGTERM, syscall.SIGINT)
	s := <-sig
	log.Info("server_shutdown", "signal", s.String())
	close(stop)
	// Tell the open SSE streams we are going before waiting on them. Hub
	// Shutdown had no caller outside its own test, so every restart sat out
	// the full 5s grace period: http.Server.Shutdown waits for active handlers
	// and does not cancel their request contexts, and an SSE handler is active
	// by design until its client goes away (#393).
	srv.Hub.Shutdown()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return httpServer.Shutdown(ctx)
}
