// Dates are always taken in Romania's time zone, so months and days change at local midnight.
export const TIME_ZONE = 'Europe/Bucharest';

const dayFormat = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** "2026-12-31" (built from parts, so it does not depend on how a locale writes dates) */
export function dayKey(date = new Date()) {
  const p = Object.fromEntries(dayFormat.formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** "2026-12" */
export const monthKey = (date = new Date()) => dayKey(date).slice(0, 7);

/** Whole days from day a to day b ("2026-12-30" -> "2027-01-01" = 2). */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** "2026-12" -> "December 2026" */
export function monthLabel(month) {
  const [year, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(year, m - 1, 15));
}
