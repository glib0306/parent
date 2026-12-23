/** Date helpers. All persisted dates use UTC-naive 'YYYY-MM-DD' and 'YYYY-MM-DD HH:MM:SS'. */
export function toSqlDateTime(d: Date = new Date()): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function toSqlDate(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60000);
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86400000);
}

/** Converts a DB 'YYYY-MM-DD HH:MM:SS' (stored as UTC) to ISO-8601. */
export function isoFromSql(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.length === 10) return value;
  return value.replace(' ', 'T') + 'Z';
}

/** Parses an ISO / 'YYYY-MM-DD HH:MM' string into a SQL UTC datetime. */
export function sqlFromIso(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date');
  return toSqlDateTime(d);
}
