// Outreach Hub display helpers. Philly time, with no zone label (Jay's rule: never write ET, EST or EDT).

const TZ = "America/New_York";

/** e.g. "Dec 11, 1:30 PM" in Philly time. */
export function phillyDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Today's date in Philly as YYYY-MM-DD. */
export const phillyToday = (now: Date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);

/** "2026-12-17" -> "Thu, Dec 17". The date is a calendar date, so it is read at noon UTC to avoid shifting a day. */
export function slotDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}
