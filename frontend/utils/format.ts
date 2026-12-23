/** Display helpers. Never throw on bad input: the backend is developed in parallel. */

export function fullName(p: { firstName?: string | null; lastName?: string | null; name?: string | null }): string {
  if (p.name) return p.name;
  return [p.firstName, p.lastName].filter(Boolean).join(' ') || '—';
}

function parse(value: string | null | undefined): Date | null {
  if (!value) return null;
  // Plain YYYY-MM-DD is a calendar date: render it without timezone shifting.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

export function formatDate(value: string | null | undefined): string {
  const d = parse(value);
  return d ? d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
}

export function formatDateTime(value: string | null | undefined): string {
  const d = parse(value);
  return d
    ? d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';
}

export function formatShortDate(value: string | null | undefined): string {
  const d = parse(value);
  return d ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
}

export function timeAgo(value: string | null | undefined): string {
  const d = parse(value);
  if (!d) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
  return formatDate(value);
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || isNaN(value)) return '—';
  return `${Number(value).toFixed(digits)}%`;
}

export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || isNaN(value)) return '—';
  return Number.isInteger(value) ? String(value) : Number(value).toFixed(digits);
}

/** Local YYYY-MM-DD for today (or offset by n days). */
export function isoDate(offsetDays = 0, base: Date = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Value for <input type="datetime-local"> → ISO-8601 string (with timezone). */
export function localDateTimeToIso(value: string): string {
  const d = new Date(value);
  return isNaN(d.getTime()) ? value : d.toISOString();
}

export function humanize(code: string | null | undefined): string {
  if (!code) return '—';
  const s = code.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');
}
