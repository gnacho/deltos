package api

import (
	"net/http"
	"strings"
	"testing"
)

// Issue #406: the app relied on X-Frame-Options for clickjacking, and a reverse
// proxy that rewrites that header (the home deployment sits behind one that
// forces SAMEORIGIN on every route) left the app with no protection at all.
// frame-ancestors travels in the CSP, which proxies pass through untouched.
func TestSecurityHeaders(t *testing.T) {
	ts, _, _ := bootAPIServer(t)
	defer ts.Close()

	res, err := http.Get(ts.URL + "/health")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()

	csp := res.Header.Get("Content-Security-Policy")
	for _, directiva := range []string{
		"default-src 'self'",
		"frame-ancestors 'none'",
		"base-uri 'self'",
		"form-action 'self'",
		"object-src 'none'",
	} {
		if !strings.Contains(csp, directiva) {
			t.Errorf("the CSP is missing %q: %s", directiva, csp)
		}
	}

	if got := res.Header.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
	if got := res.Header.Get("X-Frame-Options"); got != "DENY" {
		t.Errorf("X-Frame-Options = %q, want DENY", got)
	}
	if got := res.Header.Get("Referrer-Policy"); got != "strict-origin-when-cross-origin" {
		t.Errorf("Referrer-Policy = %q", got)
	}
}
