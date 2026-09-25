export const RESTAURANT_TIME_ZONE = "Europe/Berlin";

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: RESTAURANT_TIME_ZONE,
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function partsAt(value: Date) {
  const parts = Object.fromEntries(partsFormatter.formatToParts(value).map(part => [part.type, part.value]));
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
  };
}

export function restaurantDateKey(value: Date = new Date()) {
  const { year, month, day } = partsAt(value);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function shiftDateKey(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function restaurantMidnightUtc(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const wallClockMidnight = Date.UTC(year, month - 1, day);
  let utc = wallClockMidnight;
  // Converge on the offset at midnight itself, including DST changeover days.
  for (let index = 0; index < 3; index++) {
    const parts = partsAt(new Date(utc));
    const wallClockAtGuess = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const next = wallClockMidnight - (wallClockAtGuess - utc);
    if (next === utc) break;
    utc = next;
  }
  return new Date(utc);
}

export function restaurantDayBounds(dateKey: string) {
  return {
    from: restaurantMidnightUtc(dateKey).toISOString(),
    to: restaurantMidnightUtc(shiftDateKey(dateKey, 1)).toISOString(),
  };
}

export function restaurantReportBounds(range: "today" | "week" | "month" | "year", now: Date = new Date()) {
  const today = restaurantDateKey(now);
  const fromDate = range === "week" ? shiftDateKey(today, -6)
    : range === "month" ? `${today.slice(0, 7)}-01`
    : range === "year" ? `${today.slice(0, 4)}-01-01` : today;
  return {
    from: restaurantMidnightUtc(fromDate).toISOString(),
    to: restaurantMidnightUtc(shiftDateKey(today, 1)).toISOString(),
  };
}
