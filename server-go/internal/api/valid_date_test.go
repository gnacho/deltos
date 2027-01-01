package api

import "testing"

func TestValidDate(t *testing.T) {
	for in, want := range map[string]bool{
		"2027-02-28": true, "2028-02-29": true,
		"2027-02-31": false, "2027-02-29": false, "2027-13-01": false, "2027-00-10": false,
		"2027-1-5": false, "": false, "2027-01-01T00:00": false,
	} {
		if got := validDate(in); got != want {
			t.Errorf("validDate(%q) = %v, want %v", in, got, want)
		}
	}
}
