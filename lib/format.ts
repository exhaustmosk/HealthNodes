const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** "2026-06-12" → "Jun 12, 2026". Falls back to the raw value if unparseable. */
export function formatRecordDate(value: string | null): string {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  const m = MONTHS[Number(month) - 1] ?? month;
  return `${m} ${Number(day)}, ${year}`;
}

/** Relative "2h ago" style label from an ISO timestamp. */
export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Date.now() - then;
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  return formatRecordDate(iso);
}

/** Minutes remaining until an ISO timestamp, e.g. "42 mins". */
export function expiresInLabel(iso: string | null): string {
  if (!iso) return "No expiry";
  const diff = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diff) || diff <= 0) return "Expired";
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"}`;
  const hours = Math.round(mins / 60);
  return `${hours} hr${hours === 1 ? "" : "s"}`;
}
