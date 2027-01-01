package recurrence

import "testing"

// A monthly series on day 31 goes back to day 31 after a short month (#427).
func TestMonthlyKeepsItsDay(t *testing.T) {
	series := func(start string, interval int, want ...string) {
		t.Helper()
		rec := &Recurrence{Freq: "monthly", Interval: interval, Mode: "due"}
		due := start
		for i, w := range want {
			RememberMonthDay(rec, due)
			rec = ParseRecurrence(SerializeRecurrence(rec)) // as stored
			if due = NextOccurrence(due, rec); due != w {
				t.Fatalf("%s, step %d = %s, want %s", start, i+1, due, w)
			}
		}
	}
	series("2027-01-31", 1, "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31")
	series("2027-01-30", 1, "2027-02-28", "2027-03-30", "2027-04-30", "2027-05-30")
	series("2028-01-31", 1, "2028-02-29", "2028-03-31")
	series("2027-08-31", 6, "2028-02-29", "2028-08-31")
	series("2027-01-28", 1, "2027-02-28", "2027-03-28")
	series("2027-02-28", 1, "2027-03-28")
}

func TestRememberMonthDay(t *testing.T) {
	for _, tc := range []struct {
		name string
		rec  Recurrence
		due  string
		want int
	}{
		{"first instance", Recurrence{Freq: "monthly", Mode: "due"}, "2027-01-31", 31},
		{"short month keeps it", Recurrence{Freq: "monthly", Mode: "due", MonthDay: 31}, "2027-02-28", 31},
		{"date moved by hand wins", Recurrence{Freq: "monthly", Mode: "due", MonthDay: 31}, "2027-02-15", 0},
		{"moved to day 30 of a long month", Recurrence{Freq: "monthly", Mode: "due", MonthDay: 31}, "2027-03-30", 30},
		{"weekly has none", Recurrence{Freq: "weekly", Mode: "due", MonthDay: 31}, "2027-01-31", 0},
		{"on completion has none", Recurrence{Freq: "monthly", Mode: "completion", MonthDay: 31}, "2027-01-31", 0},
	} {
		rec := tc.rec
		if RememberMonthDay(&rec, tc.due); rec.MonthDay != tc.want {
			t.Errorf("%s: %d, want %d", tc.name, rec.MonthDay, tc.want)
		}
	}
}

// A late completion skips months but not the day.
func TestComputeNextDueMonthlyCatchUp(t *testing.T) {
	due, raw := "2027-01-31", `{"freq":"monthly","interval":1,"weekdays":null,"mode":"due"}`
	got := ComputeNextDue(nil, RecurrentTask{ID: "x", DueDate: &due, Recurrence: &raw}, "2027-03-05")
	if got == nil || *got != "2027-03-31" {
		t.Fatalf("got %v, want 2027-03-31", got)
	}
}
