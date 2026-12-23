import ExcelJS from 'exceljs';

/** CSV / XLSX helpers shared by imports, exports and reports. */

/** RFC 4180 parser (quoted fields, escaped quotes, CRLF/LF, optional BOM). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Escapes a CSV cell and neutralizes spreadsheet formulas (CSV injection). */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return '﻿' + [header.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>;
    if ('text' in o) return String(o.text);
    if ('result' in o) return String(o.result);
    if ('richText' in o) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    return '';
  }
  return String(v);
}

export async function readXlsx(buffer: Buffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(buffer as any);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const values: string[] = [];
    for (let c = 1; c <= ws.columnCount; c++) values.push(cellText(row.getCell(c).value).trim());
    rows.push(values);
  });
  return rows.filter((r) => r.some((c) => c !== ''));
}

/** Header row → array of objects keyed by the (case-insensitive) header names. */
export function rowsToObjects(rows: string[][]): { line: number; data: Record<string, string> }[] {
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().replace(/\s+/g, '').toLowerCase());
  return rows.slice(1).map((r, i) => {
    const data: Record<string, string> = {};
    header.forEach((h, idx) => { if (h) data[h] = (r[idx] || '').trim(); });
    return { line: i + 2, data };
  });
}

export async function toXlsx(sheets: { name: string; header: string[]; rows: unknown[][] }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SLPPCS';
  wb.created = new Date();
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name.slice(0, 31));
    ws.addRow(sheet.header);
    ws.getRow(1).font = { bold: true };
    for (const r of sheet.rows) {
      ws.addRow(r.map((v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v === null || v === undefined ? '' : v)));
    }
    ws.columns.forEach((col, i) => {
      const lengths = [sheet.header[i] || '', ...sheet.rows.map((r) => (r[i] === null || r[i] === undefined ? '' : String(r[i])))].map((s) => s.length);
      col.width = Math.min(50, Math.max(10, ...lengths) + 2);
    });
  }
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
