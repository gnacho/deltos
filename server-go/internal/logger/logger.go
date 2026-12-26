// Package logger provides a small structured JSON logger with child loggers
// and levels, functionally equivalent to the pino logger used by the Node
// server (one JSON object per line: time, level, event, fields).
package logger

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"os"
	"strings"
	"sync"
	"time"
)

type Level int

const (
	Debug Level = iota
	Info
	Warn
	Error
)

func (l Level) String() string {
	switch l {
	case Debug:
		return "debug"
	case Info:
		return "info"
	case Warn:
		return "warn"
	case Error:
		return "error"
	}
	return "info"
}

// sink is the destination shared by the root logger and every child. It is a
// pointer so SetOutput and SetLevel reach children too: they used to be copied
// into each Child, which made both setters silently useless on the component
// loggers, i.e. on every logger the application actually uses.
type sink struct {
	mu  sync.Mutex
	out io.Writer
	min Level
}

// Logger writes JSON lines. Safe for concurrent use.
type Logger struct {
	sink     *sink
	fields   map[string]any
	nowFn    func() time.Time
	outputFn func(io.Writer, []byte) // hook for tests
}

var root = &Logger{
	// stdout, as docs/logging.md says and as the Node server did with pino.
	// journald captures both streams identically, but anything that pipes the
	// process expects the log on stdout.
	sink:   &sink{out: os.Stdout, min: fromEnvLevel()},
	fields: map[string]any{},
	nowFn:  time.Now,
}

func fromEnvLevel() Level {
	switch os.Getenv("LOG_LEVEL") {
	case "debug":
		return Debug
	case "warn":
		return Warn
	case "error":
		return Error
	default:
		return Info
	}
}

// L is the application-wide root logger.
func L() *Logger { return root }

// Child returns a logger that always includes the given fields (e.g.
// component=db), mirroring logger.child({component}) in the Node server.
func (l *Logger) Child(fields map[string]any) *Logger {
	merged := make(map[string]any, len(l.fields)+len(fields))
	for k, v := range l.fields {
		merged[k] = v
	}
	for k, v := range fields {
		merged[k] = v
	}
	return &Logger{sink: l.sink, fields: merged, nowFn: l.nowFn, outputFn: l.outputFn}
}

// SetOutput redirects every logger sharing the root sink (tests).
func SetOutput(w io.Writer) {
	root.sink.mu.Lock()
	defer root.sink.mu.Unlock()
	root.sink.out = w
}

// SetLevel sets the minimum level of every logger sharing the root sink.
func SetLevel(l Level) {
	root.sink.mu.Lock()
	defer root.sink.mu.Unlock()
	root.sink.min = l
}

// redactedKeys are censored whole, matched case-insensitively. Mirrors the
// canonical list in docs/logging.md. Redaction is by KEY, never by regex over
// the message: a pattern over free text both misses encodings and mangles
// legitimate values.
var redactedKeys = map[string]struct{}{
	"password": {}, "passwd": {}, "pwd": {}, "secret": {}, "token": {},
	"access_token": {}, "refresh_token": {}, "id_token": {}, "api_key": {},
	"apikey": {}, "authorization": {}, "auth": {}, "cookie": {}, "set-cookie": {},
	"session": {}, "session_id": {}, "email": {}, "credentials": {},
	"private_key": {}, "client_secret": {},
}

// redactedSubstrings catch the keys nobody thought to list.
var redactedSubstrings = []string{"token", "secret", "password"}

const redactedValue = "[REDACTED]"

// redactKey reports whether a field must be censored.
func redactKey(k string) bool {
	lower := strings.ToLower(k)
	if _, ok := redactedKeys[lower]; ok {
		return true
	}
	for _, s := range redactedSubstrings {
		if strings.Contains(lower, s) {
			return true
		}
	}
	return false
}

// UserHash turns a user id into the stable pseudonym used in logs: u_ plus the
// first 12 hex of its SHA-256. Correlates across lines without carrying the id
// itself. Unsalted on purpose: the ids are random UUIDs, so there is no
// dictionary to walk back, and a per-process salt would break correlation
// across restarts, which is the whole point of the field.
func UserHash(id string) string {
	if id == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(id))
	return "u_" + hex.EncodeToString(sum[:])[:12]
}

func (l *Logger) log(level Level, event string, kv []any) {
	l.sink.mu.Lock()
	min := l.sink.min
	l.sink.mu.Unlock()
	if level < min {
		return
	}
	entry := make(map[string]any, len(l.fields)+len(kv)/2+3)
	for k, v := range l.fields {
		if redactKey(k) {
			v = redactedValue
		}
		entry[k] = v
	}
	for i := 0; i+1 < len(kv); i += 2 {
		if k, ok := kv[i].(string); ok {
			if redactKey(k) {
				entry[k] = redactedValue
				continue
			}
			entry[k] = kv[i+1]
		}
	}
	// time/level/event are set last, so a field named "level" cannot forge one.
	entry["time"] = l.nowFn().UTC().Format(time.RFC3339Nano)
	entry["level"] = level.String()
	entry["event"] = event
	b, err := json.Marshal(entry)
	if err != nil {
		return
	}
	b = append(b, '\n')
	l.sink.mu.Lock()
	defer l.sink.mu.Unlock()
	if l.outputFn != nil {
		l.outputFn(l.sink.out, b)
		return
	}
	_, _ = l.sink.out.Write(b)
}

func (l *Logger) Debug(event string, kv ...any) { l.log(Debug, event, kv) }
func (l *Logger) Info(event string, kv ...any)  { l.log(Info, event, kv) }
func (l *Logger) Warn(event string, kv ...any)  { l.log(Warn, event, kv) }
func (l *Logger) Error(event string, kv ...any) { l.log(Error, event, kv) }
