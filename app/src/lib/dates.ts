/** Local calendar day as YYYY-MM-DD (never via toISOString, which is UTC). */
export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function todayKey(): string {
  return dayKey(new Date());
}

/** Whole days from a to b (negative when b is earlier). */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86400000,
  );
}

export type SnoozeOption = { key: 'tomorrow' | 'weekend' | 'nextWeek'; date: string };

/** Tomorrow, next Saturday and next Monday, without offering the same day twice. */
export function snoozeOptions(now = new Date()): SnoozeOption[] {
  const plus = (days: number) =>
    dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
  const until = (weekday: number) => (weekday - now.getDay() + 7) % 7 || 7;
  const all: SnoozeOption[] = [
    { key: 'tomorrow', date: plus(1) },
    { key: 'weekend', date: plus(until(6)) },
    { key: 'nextWeek', date: plus(until(1)) },
  ];
  return all.filter((o, i) => all.findIndex((x) => x.date === o.date) === i);
}
