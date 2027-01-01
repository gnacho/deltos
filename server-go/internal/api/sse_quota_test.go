package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func openEvents(t *testing.T, ts *httptest.Server, cookie string) int {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL+"/api/events", nil)
	req.Header.Set("Cookie", cookie)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { res.Body.Close() })
	return res.StatusCode
}

// Demo sessions have their own live-sync quota, so they never use up the one
// of the real accounts.
func TestDemoStreamsDoNotUseTheRealQuota(t *testing.T) {
	ts, _, _ := bootAPIDemo(t)
	res, b := doReq(t, ts, http.MethodPost, "/api/auth/demo", nil, nil)
	if res.StatusCode != 200 {
		t.Fatalf("demo = %d %s", res.StatusCode, b)
	}
	demo := cookieOf(t, res)
	for i := 0; i < 20; i++ {
		if got := openEvents(t, ts, demo); got != 200 {
			t.Fatalf("demo stream %d = %d", i, got)
		}
	}
	if got := openEvents(t, ts, demo); got != http.StatusTooManyRequests {
		t.Fatalf("demo stream over the quota = %d, want 429", got)
	}
	admin := loginAdmin(t, ts)
	for i := 0; i < 20; i++ {
		if got := openEvents(t, ts, admin.cookie); got != 200 {
			t.Fatalf("real stream %d = %d, want 200", i, got)
		}
	}
	if got := openEvents(t, ts, admin.cookie); got != http.StatusTooManyRequests {
		t.Fatalf("real stream over the quota = %d, want 429", got)
	}
}
