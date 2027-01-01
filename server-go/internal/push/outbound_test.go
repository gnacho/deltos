package push

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"
)

func TestValidEndpoint(t *testing.T) {
	for in, want := range map[string]bool{
		"https://push.example.com/sub/abc":  true,
		"https://8.8.8.8/sub":               true,
		"http://push.example.com/sub/abc":   false,
		"https://user:pw@push.example.com/": false,
		"https://127.0.0.1/sub":             false,
		"https://192.168.1.10/sub":          false,
		"https://[::1]/sub":                 false,
		"https://[::ffff:10.0.0.1]/sub":     false,
		"https:///sub":                      false,
		"":                                  false,
	} {
		if got := ValidEndpoint(in); got != want {
			t.Errorf("ValidEndpoint(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestIsPublicIP(t *testing.T) {
	for in, want := range map[string]bool{
		"1.1.1.1": true, "172.32.0.1": true, "2606:4700::1111": true,
		"0.0.0.0": false, "10.1.2.3": false, "100.64.0.1": false, "127.0.0.1": false,
		"169.254.169.254": false, "172.16.0.1": false, "192.168.0.1": false, "198.18.0.1": false,
		"224.0.0.1": false, "255.255.255.255": false,
		"::1": false, "fe80::1": false, "fd00::1": false, "64:ff9b::a00:1": false,
		"2002:a00:1::": false, "2001:db8::1": false, "::ffff:192.168.0.1": false,
	} {
		if got := isPublicIP(netip.MustParseAddr(in)); got != want {
			t.Errorf("isPublicIP(%s) = %v, want %v", in, got, want)
		}
	}
}

// The check runs on the address being dialled, so a name that resolves to the
// local network is refused too.
func TestDefaultClientRefusesLocalDestinations(t *testing.T) {
	hits := 0
	srv := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hits++ }))
	defer srv.Close()
	client := New("", "", "").httpClient
	port := srv.Listener.Addr().String()[len("127.0.0.1:"):]
	for _, url := range []string{srv.URL, "https://localhost:" + port} {
		req, _ := http.NewRequest(http.MethodPost, url, nil)
		res, err := client.Do(req)
		if err == nil {
			res.Body.Close()
		}
		if !errors.Is(err, errBlockedDestination) {
			t.Errorf("POST %s: err = %v, want a blocked destination", url, err)
		}
	}
	if hits != 0 {
		t.Fatalf("local server got %d requests", hits)
	}
}
