/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF line endings, optional byte-order mark. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

function csvField(value: string | number | null): string {
  const s = value === null ? '' : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: (string | number | null)[][]): string {
  return rows.map((r) => r.map(csvField).join(',')).join('\n') + '\n';
}

export class InputFormatError extends Error {}

/**
 * Find the header row (the first of the first 25 rows that has every required
 * column) and return a lookup from column role to index. Schedules exported
 * from drawings often have title rows above the table.
 */
export function locateColumns<K extends string>(
  rows: string[][],
  aliases: Record<K, RegExp>,
  required: NoInfer<K>[],
  label: string,
): { header: number; col: Record<K, number> } {
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const cells = rows[r]!.map((c) => c.trim());
    const col = Object.fromEntries(
      (Object.keys(aliases) as K[]).map((k) => [k, cells.findIndex((c) => aliases[k].test(c))]),
    ) as Record<K, number>;
    if (required.every((k) => col[k] >= 0)) return { header: r, col };
  }
  throw new InputFormatError(`Couldn't find the ${label} table: it needs columns for ${required.join(', ')}.`);
}
