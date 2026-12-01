import { canonicalTag, tagFromDescription } from './schedules.ts';

/**
 * Read equipment and panel schedules straight out of a drawing PDF.
 *
 * CAD exports keep every piece of text at its position on the sheet, so a
 * schedule can be rebuilt from geometry: find the header row, take each
 * column's position from its header, and read the rows beneath it. Every
 * value keeps its page and box, so it can be shown highlighted on the sheet
 * it came from. Scanned drawings have no text layer and are reported as such.
 */

export interface Word {
  text: string;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  page: number;
}

export interface Box {
  page: number;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
}

/** Where a schedule row came from: the sheet, the row's box and each field's box. */
export interface Provenance {
  sheet: string;
  page: number;
  row: Box;
  fields: Record<string, Box>;
}

export interface FoundTable {
  kind: 'equipment' | 'panel' | 'connection';
  title: string;
  sheet: string;
  page: number;
  rows: number;
}

export interface Extraction {
  mechanical: string[][];
  panels: string[][];
  /** Keyed "eq:TAG" for equipment rows and "ckt:PANEL:CIRCUIT" for circuits. */
  provenance: Record<string, Provenance>;
  tables: FoundTable[];
  pages: number;
  /** Pages with no text layer (scans), which can't be read this way. */
  imageOnlyPages: number[];
}

export const MECH_HEADER = ['Tag', 'Description', 'Area Served', 'Volts', 'Phase', 'MCA', 'MOCP', 'HP / kW', 'Disconnect', 'Sheet', 'Remarks'];
export const PANEL_HEADER = ['Panel', 'Sheet', 'System', 'Circuit', 'Description', 'Breaker (A)', 'Poles', 'Wire', 'Load (kVA)'];

interface Line {
  page: number;
  top: number;
  bottom: number;
  words: Word[];
}

/** Highest page number in a word list (a loop, not Math.max(...): spec books run to hundreds of thousands of words). */
export function lastPage(words: Word[]): number {
  let n = 0;
  for (const w of words) if (w.page > n) n = w.page;
  return n;
}

const h = (w: Word) => w.bottom - w.top;
const cx = (w: Word) => (w.x0 + w.x1) / 2;

function union(ws: Word[]): Box {
  return {
    page: ws[0]!.page,
    x0: Math.min(...ws.map((w) => w.x0)),
    x1: Math.max(...ws.map((w) => w.x1)),
    top: Math.min(...ws.map((w) => w.top)),
    bottom: Math.max(...ws.map((w) => w.bottom)),
  };
}

/** Group words into text lines by vertical position. */
export function toLines(words: Word[]): Line[] {
  const sorted = [...words].sort((a, b) => a.page - b.page || a.top - b.top || a.x0 - b.x0);
  const out: Line[] = [];
  for (const w of sorted) {
    const last = out.at(-1);
    const lastH = last ? h(last.words[0]!) : 0;
    // Same line: same baseline region and similar text size (title-block lettering is much larger).
    if (last && last.page === w.page && Math.abs(w.top - last.top) <= Math.max(1, h(w) * 0.45) && h(w) < lastH * 1.5 && lastH < h(w) * 1.5) {
      last.words.push(w);
      last.bottom = Math.max(last.bottom, w.bottom);
    } else {
      out.push({ page: w.page, top: w.top, bottom: w.bottom, words: [w] });
    }
  }
  for (const l of out) {
    l.words.sort((a, b) => a.x0 - b.x0);
    // Some exports emit text one character at a time; rejoin characters that touch.
    const merged: Word[] = [];
    for (const w of l.words) {
      const prev = merged.at(-1);
      if (prev && w.x0 - prev.x1 < h(w) * 0.12 && w.x0 >= prev.x0) {
        merged[merged.length - 1] = { ...prev, text: prev.text + w.text, x1: Math.max(prev.x1, w.x1), bottom: Math.max(prev.bottom, w.bottom) };
      } else merged.push(w);
    }
    l.words = merged;
  }
  return out;
}

const lineHeight = (lines: Line[]) => {
  const hs = lines.flatMap((l) => l.words.map(h)).sort((a, b) => a - b);
  return hs[Math.floor(hs.length / 2)] ?? 8;
};

const num = (s: string) => {
  const m = /\d+(?:\.\d+)?/.exec(s);
  return m ? Number(m[0]) : NaN;
};

/** The sheet number in the title block: bottom-right, e.g. "M2.00" or "E-602". */
export function sheetOf(pageWords: Word[]): string {
  if (pageWords.length === 0) return '';
  const W = Math.max(...pageWords.map((w) => w.x1));
  const H = Math.max(...pageWords.map((w) => w.bottom));
  const cands = pageWords.filter((w) => /^[A-Z]{1,2}-?\d{1,3}(?:\.\d{1,2})?$/.test(w.text) && w.x0 > W * 0.7 && w.top > H * 0.75);
  cands.sort((a, b) => b.x1 + b.bottom - (a.x1 + a.bottom));
  return cands[0]?.text ?? '';
}

/** Merge header words that sit close together into cells: "EQUIP. NO", "TRIP RATING". */
function cells(words: Word[], keys: [string, RegExp][] = []): Word[][] {
  const out: Word[][] = [];
  const isKey = (w: Word) => keyOf(keys, w.text) !== null;
  for (const w of [...words].sort((a, b) => a.x0 - b.x0)) {
    const last = out.at(-1);
    // A keyword header ("MCA", "V/PH/HZ") is always its own column, however tightly the header is set.
    // A keyword always starts a new column; ordinary words join the cell before them ("AREA SERVED", "EQUIP. NO").
    const joinable = last && !isKey(w);
    if (joinable && w.x0 - last.at(-1)!.x1 < h(w) * 0.6 && Math.abs(w.top - last[0]!.top) < h(w) * 0.5) last.push(w);
    else out.push([w]);
  }
  return out;
}

const cellText = (c: Word[]) => c.map((w) => w.text).join(' ');
const cellCenter = (c: Word[]) => (c[0]!.x0 + c.at(-1)!.x1) / 2;

interface Column {
  key: string;
  center: number;
  lo: number;
  hi: number;
}

/** Columns from header cells: each owns the span halfway to its neighbours. */
function columnsFrom(header: { key: string; cell: Word[] }[], lh: number): Column[] {
  const sorted = [...header].sort((a, b) => cellCenter(a.cell) - cellCenter(b.cell));
  return sorted.map((c, i) => {
    const center = cellCenter(c.cell);
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    return {
      key: c.key,
      center,
      lo: prev ? (cellCenter(prev.cell) + center) / 2 : c.cell[0]!.x0 - lh * 3,
      hi: next ? (center + cellCenter(next.cell)) / 2 : c.cell.at(-1)!.x1 + lh * 12,
    };
  });
}

/**
 * Move each boundary between two columns into the widest strip of empty space
 * the data rows leave between them, so long or left-aligned text stays in its
 * own column instead of being split at the midpoint between headers.
 */
function fitToRows(columns: Column[], rows: Word[][]): Column[] {
  const spans = rows.flat().map((w) => [w.x0, w.x1] as const);
  const out = columns.map((c) => ({ ...c }));
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i]!.center;
    const b = out[i + 1]!.center;
    const inside = spans
      .filter(([x0, x1]) => x1 > a && x0 < b)
      .map(([x0, x1]) => [Math.max(a, x0), Math.min(b, x1)] as const)
      .sort((p, q) => p[0] - q[0]);
    let best: [number, number] | null = null;
    let at = a;
    for (const [x0, x1] of [...inside, [b, b] as const]) {
      if (x0 > at && (!best || x0 - at > best[1] - best[0])) best = [at, x0];
      at = Math.max(at, x1);
    }
    if (best && best[1] - best[0] > 1) {
      const cut = (best[0] + best[1]) / 2;
      out[i]!.hi = cut;
      out[i + 1]!.lo = cut;
    }
  }
  return out;
}

const valueWords = (row: Word[], col: Column | undefined) => (col ? row.filter((w) => cx(w) >= col.lo && cx(w) < col.hi) : []);

export const EQUIP_KEYS: [string, RegExp][] = [
  ['tag', /^(EQUIP\.?|TAG|MARK)$/i],
  ['description', /^(DESCRIPTION|SERVICE)$/i],
  ['type', /^TYPE$/i],
  ['area', /^(LOCATION|AREA|SERVES)$/i],
  ['volts', /^(V\/PH\/HZ|V\/PH|VOLTS?|VOLTAGE)$/i],
  ['phase', /^(PH|PHASE|Ø)$/i],
  ['mca', /^MCA$/i],
  ['mocp', /^(MOCP|MOP)$/i],
  ['rating', /^(HP|KW|HP\/KW)$/i],
  ['disconnect', /^(DISC\.?|DISCONNECT)$/i],
  ['remarks', /^(REMARKS|NOTES)$/i],
];

export const PANEL_KEYS: [string, RegExp][] = [
  ['circuit', /^(CKT\.?|CKT#|CIRCUIT)$/i],
  ['description', /^(DESCRIPTION|ITEM|LOAD)$/i],
  ['breaker', /^(TRIP|BREAKER|OCPD)$/i],
  ['frame', /^FRAME$/i],
  ['poles', /^(POLES?|P)$/i],
  ['wire', /^(WIRE|CONDUCTORS?)$/i],
  ['kva', /^(KVA)$/i],
];

const keyOf = (keys: [string, RegExp][], text: string) => keys.find(([, re]) => re.test(text.replace(/[:]$/, '')))?.[0] ?? null;

interface HeaderFound {
  page: number;
  anchor: Word;
  line: Line;
  x0: number;
  x1: number;
  columns: Column[];
  headerBottom: number;
}

/** Find column-table headers on a page: an anchor word ("TAG", "EQUIP. NO", "CKT") with the right keyword columns around it. */
export function findHeaders(pageLines: Line[], keys: [string, RegExp][], anchorKey: string, needs: string[][], lh: number): HeaderFound[] {
  const found: HeaderFound[] = [];
  for (const line of pageLines) {
    const anchors = line.words.filter((w) => keyOf(keys, w.text) === anchorKey);
    anchors.forEach((anchor, i) => {
      const nextAnchor = anchors[i + 1];
      const onLine = line.words.filter((w) => w.x0 >= anchor.x0 && (!nextAnchor || w.x0 < nextAnchor.x0));
      const x0 = anchor.x0 - lh * 0.8;
      const x1 = Math.min(nextAnchor ? nextAnchor.x0 - lh : Infinity, onLine.at(-1)!.x1 + lh * 2);
      // Header text in tall cells sits a little above or below the anchor's line.
      const region = pageLines.filter((l) => l.top >= line.top - lh * 4.5 && l.top <= line.bottom + lh * 2.2);
      // Header words from neighbouring lines, but never from a data row ("AHU-1 … 40 HP TOTAL") or a title ("… EQUIPMENT SCHEDULE").
      const headerWords = region.flatMap((l) => {
        if (l === line) return onLine;
        const inSpan = l.words.filter((w) => cx(w) > x0 && cx(w) < x1);
        const lead = inSpan[0]?.text ?? '';
        if (tagFromDescription(lead) || /^\d/.test(lead) || inSpan.some((w) => /^SCHEDULE$/i.test(w.text))) return [];
        return inSpan.filter((w) => keyOf(keys, w.text));
      });
      const lineCells = cells(onLine, keys).map((c) => ({ key: keyOf(keys, cellText(c)) ?? keyOf(keys, c[0]!.text) ?? `_${cellText(c)}`, cell: c }));
      const otherCells = cells(headerWords.filter((w) => !onLine.includes(w)), keys).map((c) => ({ key: keyOf(keys, cellText(c)) ?? keyOf(keys, c[0]!.text) ?? `_${cellText(c)}`, cell: c }));
      const all = [...lineCells, ...otherCells.filter((c) => !c.key.startsWith('_'))];
      const have = new Set(all.map((c) => c.key));
      if (!needs.some((group) => group.every((k) => have.has(k)))) return;
      const below = otherCells.filter((c) => c.cell[0]!.top > line.top).map((c) => c.cell[0]!.bottom);
      found.push({ page: line.page, anchor, line, x0, x1, columns: columnsFrom(all, lh), headerBottom: Math.max(...onLine.map((w) => w.bottom), ...below) });
    });
  }
  return found;
}

/** Rows under a header: lines whose first word in the table's span passes `isRow`, until something else starts in the first column. */
export function rowsUnder(header: HeaderFound, pageLines: Line[], isRow: (w: Word) => boolean, lh: number, stopAt: number): Word[][] {
  const rows: Word[][] = [];
  const first = header.columns[0]!;
  for (const l of pageLines) {
    if (l.top <= header.headerBottom + 0.5 || l.top >= stopAt) continue;
    // Centred values ("13-15-17") can start left of their header; a word that ends before the table starts belongs to the table beside it.
    const ws = l.words.filter((w) => w.x1 > header.anchor.x0 && cx(w) < header.x1);
    if (ws.length === 0) continue;
    const lead = ws[0]!;
    if (isRow(lead) && cx(lead) < first.hi + lh) {
      rows.push(ws);
    } else if (rows.length > 0 && lead.x0 < first.hi) {
      break;
    } else if (rows.length === 0 && l.top > header.headerBottom + lh * 4) {
      break;
    }
  }
  return rows;
}

const nearestAbove = (pageLines: Line[], header: HeaderFound, test: (text: string) => boolean, within: number) =>
  [...pageLines]
    .filter((l) => l.bottom <= header.line.top && l.top >= header.line.top - within)
    .reverse()
    .map((l) => l.words.filter((w) => cx(w) > header.x0 - 40 && cx(w) < header.x1 + 40))
    .find((ws) => ws.length > 0 && test(ws.map((w) => w.text).join(' ')));

function titleCaseWords(s: string): string {
  return s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bVrf\b/g, 'VRF').replace(/\bHvac\b/g, 'HVAC');
}

export function extractSchedules(words: Word[], pageCount = lastPage(words)): Extraction {
  const mechanical: string[][] = [MECH_HEADER];
  const panels: string[][] = [PANEL_HEADER];
  const provenance: Record<string, Provenance> = {};
  const tables: FoundTable[] = [];
  const seenTags = new Set<string>();
  const seenCircuits = new Set<string>();
  const imageOnlyPages: number[] = [];

  for (let page = 1; page <= pageCount; page++) {
    const pageWords = words.filter((w) => w.page === page);
    if (pageWords.length < 5) {
      imageOnlyPages.push(page);
      continue;
    }
    const pageLines = toLines(pageWords);
    const lh = lineHeight(pageLines);
    const sheet = sheetOf(pageWords) || `p. ${page}`;

    // Equipment schedules.
    const eqHeaders = findHeaders(pageLines, EQUIP_KEYS, 'tag', [['volts'], ['mca', 'mocp']], lh);
    for (const hd of eqHeaders) {
      const stop = Math.min(...eqHeaders.filter((o) => o !== hd && o.line.top > hd.line.top && o.anchor.x0 > hd.x0 - lh * 4 && o.anchor.x0 < hd.x1).map((o) => o.line.top - lh * 4), Infinity);
      const rows = rowsUnder(hd, pageLines, (w) => tagFromDescription(w.text) !== null || /^[A-Z]{1,5}-[A-Z0-9]{1,3}$/.test(w.text), lh, stop);
      if (rows.length === 0) continue;
      hd.columns = fitToRows(hd.columns, rows);
      // The title is the nearest "… SCHEDULE" line above; failing that, a short all-caps line just above ("BRANCH CIRCUIT CONTROLLER").
      const titleWords =
        nearestAbove(pageLines, hd, (t) => /SCHEDULE/i.test(t), lh * 30) ??
        nearestAbove(pageLines, hd, (t) => /^[A-Z][A-Z ]{6,40}$/.test(t) && t.split(' ').length >= 2 && !t.split(' ').some((w) => keyOf(EQUIP_KEYS, w)), lh * 16);
      const title = titleWords ? titleWords.map((w) => w.text).join(' ').replace(/\s*SCHEDULE.*$/i, '') : 'Equipment schedule';
      const col = (k: string) => hd.columns.filter((c) => c.key === k);
      const mcas = col('mca');
      const mocps = col('mocp');
      let count = 0;
      for (const row of rows) {
        const tag = row[0]!.text.replace(/,$/, '');
        const get = (k: string) => valueWords(row, col(k)[0]);
        const text = (k: string) => get(k).map((w) => w.text).join(' ');
        const voltsText = text('volts');
        const vph = /^(\d{3}(?:\/\d{3})?)\s*(?:V)?\s*\/\s*([13])(?:\s*\/\s*\d{2})?/.exec(voltsText.replace(/\s+/g, ''));
        const volts = vph ? vph[1]! : (/\d{3}(?:\/\d{3})?/.exec(voltsText)?.[0] ?? '');
        const phase = text('phase') ? String(num(text('phase'))) : vph ? vph[2]! : '';
        // TYPE is a short label ("DUCTED", "HEAT PUMP"); drop counts that spill in from a neighbouring column.
        const type = get('type').filter((w) => !/\d/.test(w.text)).map((w) => w.text).join(' ');
        const description = text('description') || (type ? `${titleCaseWords(title)} (${type.toLowerCase()})` : titleCaseWords(title));
        // Multi-chassis units list MCA/MOCP per chassis; the panel feeds each chassis as TAG1, TAG2...
        const chassis = mcas.length > 1 ? mcas.map((m, i) => ({ m, o: mocps[i], suffix: String(i + 1) })) : [{ m: mcas[0], o: mocps[0], suffix: '' }];
        for (const { m, o, suffix } of chassis) {
          const mw = valueWords(row, m);
          const ow = valueWords(row, o);
          const mca = mw.length ? num(mw.map((w) => w.text).join(' ')) : NaN;
          if (suffix && !(mca > 0)) continue;
          const t = `${tag}${suffix}`;
          const k = `eq:${canonicalTag(t)}`;
          if (seenTags.has(k)) continue;
          seenTags.add(k);
          const mocp = ow.length ? num(ow.map((w) => w.text).join(' ')) : NaN;
          mechanical.push([
            t,
            description,
            text('area') ? titleCaseWords(text('area')) : '',
            volts,
            phase,
            Number.isFinite(mca) ? String(mca) : '',
            Number.isFinite(mocp) ? String(mocp) : '',
            text('rating'),
            text('disconnect'),
            sheet,
            [suffix ? `Chassis ${suffix} of ${tag}` : '', text('remarks')].filter(Boolean).join('; '),
          ]);
          const fields: Record<string, Box> = { Tag: union([row[0]!]) };
          if (mw.length) fields.MCA = union(mw);
          if (ow.length) fields.MOCP = union(ow);
          if (get('volts').length) fields.Volts = union(get('volts'));
          provenance[k] = { sheet, page, row: union(row), fields };
          count++;
        }
      }
      if (count) tables.push({ kind: 'equipment', title: titleCaseWords(title), sheet, page, rows: count });
    }

    // Panel schedules laid out as one table with a circuit column.
    const pnlHeaders = findHeaders(pageLines, PANEL_KEYS, 'circuit', [['description', 'breaker', 'poles']], lh);
    for (const hd of pnlHeaders) {
      const titleWords = nearestAbove(pageLines, hd, (t) => /\b(PANEL|PANELBOARD|SWITCHBOARD|BOARD)\s+\S+\s+SCHEDULE\b/i.test(t) || /^\s*PANEL\s+\S+\s*$/i.test(t), lh * 30);
      const name = panelName(titleWords?.map((w) => w.text).join(' ') ?? '');
      if (!name) continue;
      const system = systemNear(pageLines, hd, lh);
      const rows = rowsUnder(hd, pageLines, (w) => /^\d{1,3}(?:[-,]\d{1,3})*$/.test(w.text), lh, Infinity);
      hd.columns = fitToRows(hd.columns, rows);
      const col = (k: string) => hd.columns.find((c) => c.key === k);
      let count = 0;
      // Descriptions are left-aligned and run long, so they are whatever sits between the circuit number and the next column.
      const afterDesc = hd.columns.filter((c) => c.center > (col('description')?.center ?? Infinity)).sort((a, b) => a.center - b.center)[0];
      for (const row of rows) {
        const descWords = row.slice(1).filter((w) => !afterDesc || cx(w) < afterDesc.lo);
        const get = (k: string) => (k === 'description' ? descWords : k === 'circuit' ? [row[0]!] : valueWords(row, col(k)));
        const text = (k: string) => get(k).map((w) => w.text).join(' ');
        const circuit = text('circuit').replace(/,/g, '-');
        const description = text('description');
        if (!description || /^(SPACE|--)$/i.test(description)) continue;
        const breaker = num(text('breaker'));
        if (!Number.isFinite(breaker)) continue;
        const k = `ckt:${name}:${circuit}`;
        if (seenCircuits.has(k)) continue;
        seenCircuits.add(k);
        panels.push([name, sheet, system, circuit, description, String(breaker), String(num(text('poles')) || 1), text('wire'), text('kva')]);
        provenance[k] = { sheet, page, row: union(row), fields: fieldBoxes({ Description: get('description'), Breaker: get('breaker'), Poles: get('poles'), Wire: get('wire') }) };
        count++;
      }
      if (count) tables.push({ kind: 'panel', title: `Panel ${name}`, sheet, page, rows: count });
    }

    // Two-sided panelboard schedules: odd circuits on the left, even on the right.
    for (const block of twoSidedBlocks(pageLines, lh)) {
      let count = 0;
      for (const r of block.rows) {
        const k = `ckt:${block.name}:${r.circuit}`;
        if (seenCircuits.has(k)) continue;
        seenCircuits.add(k);
        panels.push([block.name, sheet, block.system, r.circuit, r.description, String(r.breaker), String(r.poles), '', '']);
        provenance[k] = { sheet, page, row: union(r.words), fields: fieldBoxes({ Description: r.descWords, Breaker: r.breakerWords, Poles: r.poleWords }) };
        count++;
      }
      if (count) tables.push({ kind: 'panel', title: `Panel ${block.name}`, sheet, page, rows: count });
    }
  }

  return { mechanical, panels, provenance, tables, pages: pageCount, imageOnlyPages };
}

function fieldBoxes(f: Record<string, Word[]>): Record<string, Box> {
  return Object.fromEntries(Object.entries(f).filter(([, ws]) => ws.length > 0).map(([k, ws]) => [k, union(ws)]));
}

function panelName(title: string): string | null {
  const m = /\b(?:PANEL|PANELBOARD|SWITCHBOARD|BOARD)\s+([A-Z0-9][A-Z0-9-]*)/i.exec(title);
  return m && !/^SCHEDULE$/i.test(m[1]!) ? m[1]!.toUpperCase() : null;
}

/** The panel's voltage: text after "VOLTAGE:" above the table, or anything shaped like 480Y/277. */
function systemNear(pageLines: Line[], hd: HeaderFound, lh: number): string {
  const ws = nearestAbove(pageLines, hd, (t) => /VOLTAGE:|\d{3}\s*Y?\s*\/\s*\d{3}/i.test(t), lh * 30);
  if (!ws) return '';
  const text = ws.map((w) => w.text).join(' ');
  const after = /VOLTAGE:\s*(.+?)(?:\s+[A-Z.\s]+:|$)/i.exec(text);
  return (after?.[1] ?? /\d{3}\s*Y?\s*\/\s*\d{3}[^:]*/.exec(text)?.[0] ?? '').trim();
}

interface SideRow {
  circuit: string;
  description: string;
  breaker: number;
  poles: number;
  words: Word[];
  descWords: Word[];
  breakerWords: Word[];
  poleWords: Word[];
}

const ckts = (n: number, poles: number) => Array.from({ length: poles }, (_, i) => n + 2 * i).join('-');
const STATUS = /^(R|E|N|SR|--)$/;

/**
 * Panelboard schedules: a header row "# ITEM … ITEM #" with odd circuits on
 * the left and even on the right, under a title "PANEL AC1A SCHEDULE".
 * Each pair of ITEM headers is one table; its title is the nearest one above.
 */
export function twoSidedBlocks(pageLines: Line[], lh: number): { name: string; system: string; rows: SideRow[] }[] {
  const titles: { name: string; word: Word; line: Line }[] = [];
  for (const l of pageLines) {
    l.words.forEach((w, i) => {
      if (/^(PANEL|PANELBOARD)$/i.test(w.text) && l.words[i + 2] && /^SCHEDULE$/i.test(l.words[i + 2]!.text)) {
        titles.push({ name: l.words[i + 1]!.text.toUpperCase(), word: l.words[i + 1]!, line: l });
      }
    });
  }
  const tables: { x0: number; x1: number; header: Line }[] = [];
  for (const l of pageLines) {
    const items = l.words.map((w, i) => ({ w, i })).filter(({ w }) => /^ITEM$/i.test(w.text));
    for (let k = 0; k + 1 < items.length; k += 2) {
      const a = items[k]!;
      const b = items[k + 1]!;
      tables.push({ x0: (l.words[a.i - 1] ?? a.w).x0 - lh * 0.5, x1: (l.words[b.i + 1] ?? b.w).x1 + lh * 0.5, header: l });
    }
  }
  const out: { name: string; system: string; rows: SideRow[] }[] = [];
  for (const t of tables) {
    const mid = (t.x0 + t.x1) / 2;
    const title = titles
      .filter((ti) => ti.line.top < t.header.top && ti.line.top > t.header.top - lh * 30 && cx(ti.word) > t.x0 - lh * 10 && cx(ti.word) < t.x1 + lh * 10)
      .sort((a, b) => Math.abs(cx(a.word) - mid) - Math.abs(cx(b.word) - mid) || b.line.top - a.line.top)[0];
    if (!title) continue;
    const nextHeader = tables.filter((o) => o.header.top > t.header.top && o.x0 < t.x1 && o.x1 > t.x0).map((o) => o.header.top - lh * 8);
    const end = Math.min(Infinity, ...nextHeader);
    const inTable = (l: Line) => l.words.filter((w) => w.x0 >= t.x0 && w.x1 <= t.x1);
    const sysLine = pageLines
      .filter((l) => l.top > title.line.top && l.top < t.header.top)
      .map((l) => l.words.filter((w) => w.x0 >= t.x0 - lh * 6 && w.x1 <= t.x1 + lh * 6))
      .find((ws) => ws.some((w) => /^VOLTAGE:$/i.test(w.text)));
    let system = '';
    if (sysLine) {
      const i = sysLine.findIndex((w) => /^VOLTAGE:$/i.test(w.text));
      const rest: string[] = [];
      for (const w of sysLine.slice(i + 1)) {
        if (/:$/.test(w.text)) break;
        rest.push(w.text);
      }
      system = rest.join(' ');
    }
    const rows: SideRow[] = [];
    for (const l of pageLines) {
      if (l.top <= t.header.top || l.top >= end) continue;
      const ws = inTable(l);
      if (ws.length >= 4) rows.push(...sideRows(ws));
    }
    out.push({ name: title.name, system, rows });
  }
  return out;
}

/** Read the left (odd) and right (even) circuit on one panelboard line. */
function sideRows(ws: Word[]): SideRow[] {
  const out: SideRow[] = [];
  const isNum = (w: Word | undefined) => !!w && /^\d{1,3}$/.test(w.text);
  const tripAt = (i: number) => !!ws[i] && /^\d{1,4}$/.test(ws[i]!.text) && ws[i + 1]?.text === 'A';
  // Left: "<ckt> <description…> [status] <trip> A <poles>"
  let leftEnd = -1;
  if (isNum(ws[0])) {
    for (let i = 2; i < ws.length - 2; i++) {
      if (tripAt(i) && isNum(ws[i + 2]) && Number(ws[i + 2]!.text) <= 3) {
        const descEnd = STATUS.test(ws[i - 1]!.text) ? i - 1 : i;
        const desc = ws.slice(1, descEnd);
        if (desc.length && !desc.every((w) => w.text === '--')) {
          const poles = Number(ws[i + 2]!.text);
          out.push(row(Number(ws[0]!.text), poles, desc, [ws[i]!, ws[i + 1]!], [ws[i + 2]!], ws.slice(0, i + 3)));
        }
        leftEnd = i + 2;
        break;
      }
    }
  }
  // Right: "<poles> <trip> A [status] <description…> <ckt>"
  const last = ws.at(-1);
  if (isNum(last)) {
    for (let i = ws.length - 4; i > leftEnd; i--) {
      if (isNum(ws[i]) && Number(ws[i]!.text) <= 3 && tripAt(i + 1)) {
        const descStart = STATUS.test(ws[i + 3]?.text ?? '') ? i + 4 : i + 3;
        const desc = ws.slice(descStart, -1);
        if (desc.length && !desc.every((w) => w.text === '--')) {
          out.push(row(Number(last!.text), Number(ws[i]!.text), desc, [ws[i + 1]!, ws[i + 2]!], [ws[i]!], ws.slice(i)));
        }
        break;
      }
    }
  }
  return out.filter((r) => !/^(SPACE|SPARE)?$/i.test(r.description) || /SPARE/i.test(r.description));

  function row(ckt: number, poles: number, desc: Word[], breakerWords: Word[], poleWords: Word[], all: Word[]): SideRow {
    return {
      circuit: ckts(ckt, poles),
      description: desc.map((w) => w.text).join(' ').replace(/\s+,/g, ','),
      breaker: Number(breakerWords[0]!.text),
      poles,
      words: all,
      descWords: desc,
      breakerWords,
      poleWords,
    };
  }
}

/**
 * Spec book text from a PDF: lines in reading order with "--- page N ---"
 * markers, ready for the spec reader. Uses the page number printed in the
 * footer ("23 05 13 - 3" or "Page 211") when there is one.
 */
export function specTextFrom(words: Word[], pageCount = lastPage(words)): string {
  const out: string[] = [];
  for (let page = 1; page <= pageCount; page++) {
    const lines = toLines(words.filter((w) => w.page === page));
    if (lines.length === 0) continue;
    const footer = lines.slice(-3).map((l) => l.words.map((w) => w.text).join(' '));
    const printed = footer.map((t) => /^(?:page\s+)?(\d{1,4})$/i.exec(t.trim())?.[1]).find(Boolean);
    out.push(`--- page ${printed ?? page} ---`);
    for (const l of lines) {
      const t = l.words.map((w) => w.text).join(' ');
      if (printed && t.trim() === printed) continue;
      out.push(t);
    }
  }
  return out.join('\n');
}

/**
 * Electrical equipment connection schedules ("MECHANICAL EQUIPMENT CONNECTION
 * SCHEDULE"): the electrical engineer's own copy of each unit's load, MCA,
 * MOCP, voltage, wire size, disconnect and circuit. Read with the same
 * header-and-columns geometry as the other schedules. Values are kept exactly
 * as printed, so they can be compared with a hand transcription.
 */
export const CONN_HEADER = ['Tag', 'Description', 'Location', 'VA', 'HP', 'kW', 'kVA', 'MCA', 'MOCP', 'Voltage', 'Phases', 'Conduit', 'Wire', 'Disc/Fuse/Poles', 'Circuit', 'Notes', 'Sheet'];
const CONN_KEYS: [string, RegExp][] = [
  ['tag', /^NO\.?$/i],
  ['description', /^DESCRIPTION$/i],
  ['area', /^LOCATION$/i],
  ['va', /^VA$/i],
  ['hp', /^HP$/i],
  ['kw', /^KW$/i],
  ['kva', /^KVA$/i],
  ['mca', /^MCA$/i],
  ['mocp', /^MOCP$/i],
  ['volts', /^VOLTAGE$/i],
  ['phase', /^PHASES?$/i],
  ['conduit', /^CONDUIT$/i],
  ['wire', /^WIRE$/i],
  ['disconnect', /^DISC\/FUSE\/POLES$/i],
  ['circuit', /^CIRCUIT$/i],
  ['notes', /^NOTES$/i],
];
const CONN_ORDER = ['tag', 'description', 'area', 'va', 'hp', 'kw', 'kva', 'mca', 'mocp', 'volts', 'phase', 'conduit', 'wire', 'disconnect', 'circuit', 'notes'];
const CONN_FIELD: Record<string, string> = { tag: 'Tag', mca: 'MCA', mocp: 'MOCP', volts: 'Voltage', phase: 'Phases', wire: 'Wire', disconnect: 'Disc/Fuse/Poles', circuit: 'Circuit' };

export interface ConnectionReading {
  rows: string[][];
  /** Keyed "conn:TAG". */
  provenance: Record<string, Provenance>;
  tables: { title: string; sheet: string; page: number; rows: number }[];
  /** Column headers as printed, with their boxes ("WIRE SIZE", "DISC/FUSE/POLES"), for findings that rest on what a column means. */
  headers: Record<string, { text: string; box: Box; sheet: string }>;
}

export function extractConnections(words: Word[], pageCount = lastPage(words)): ConnectionReading {
  const rows: string[][] = [CONN_HEADER];
  const provenance: Record<string, Provenance> = {};
  const tables: ConnectionReading['tables'] = [];
  const headers: ConnectionReading['headers'] = {};
  for (let page = 1; page <= pageCount; page++) {
    const pageWords = words.filter((w) => w.page === page);
    if (pageWords.length < 5) continue;
    const pageLines = toLines(pageWords);
    const lh = lineHeight(pageLines);
    const sheet = sheetOf(pageWords) || `p. ${page}`;
    for (const hd of findHeaders(pageLines, CONN_KEYS, 'tag', [['mca', 'mocp', 'volts', 'wire', 'circuit']], lh)) {
      const title = nearestAbove(pageLines, hd, (t) => /CONNECTION\s+SCHEDULE/i.test(t), lh * 30);
      if (!title) continue;
      // Only the named columns; text beyond the last one belongs to whatever sits beside the schedule.
      const named = hd.columns.filter((c) => !c.key.startsWith('_') && c.center <= hd.columns.find((x) => x.key === 'notes')!.center + 1);
      const columns = named.map((c, i) => ({
        ...c,
        lo: i ? (named[i - 1]!.center + c.center) / 2 : c.lo,
        hi: named[i + 1] ? (c.center + named[i + 1]!.center) / 2 : c.center + lh * 4,
      }));
      const body = rowsUnder({ ...hd, columns }, pageLines, (w) => /^[A-Z]{1,5}-[A-Z0-9]{1,3}(?:-[A-Z0-9]{1,3})?$/.test(w.text), lh, Infinity);
      if (body.length === 0) continue;
      const fitted = fitToRows(columns, body.map((r) => r.filter((w) => cx(w) < columns.at(-1)!.hi)));
      for (const [key, name] of Object.entries(CONN_FIELD)) {
        const col = fitted.find((c) => c.key === key);
        const hw = col ? pageLines.filter((l) => l.top >= hd.line.top - lh * 0.5 && l.bottom <= hd.headerBottom + 0.5).flatMap((l) => l.words.filter((w) => cx(w) >= col.lo && cx(w) < col.hi)) : [];
        if (hw.length && !headers[name]) headers[name] = { text: hw.sort((a, b) => a.top - b.top || a.x0 - b.x0).map((w) => w.text).join(' '), box: union(hw), sheet };
      }
      let count = 0;
      for (const row of body) {
        const get = (k: string) => valueWords(row, fitted.find((c) => c.key === k));
        const text = (k: string) => get(k).map((w) => w.text).join(' ');
        const tag = text('tag');
        const k = `conn:${canonicalTag(tag)}`;
        if (!tag || provenance[k]) continue;
        rows.push([...CONN_ORDER.map(text), sheet]);
        const fields: Record<string, Box> = {};
        for (const [key, name] of Object.entries(CONN_FIELD)) if (get(key).length) fields[name] = union(get(key));
        provenance[k] = { sheet, page, row: union(row.filter((w) => cx(w) < fitted.at(-1)!.hi)), fields };
        count++;
      }
      if (count) tables.push({ title: titleCaseWords(title.map((w) => w.text).join(' ').replace(/(SCHEDULE)\b.*$/i, '$1')), sheet, page, rows: count });
    }
  }
  return { rows, provenance, tables, headers };
}

/** A unit's scheduled supply airflow, with the box of the value and of its column header. */
export interface Airflow {
  tag: string;
  cfm: number;
  sheet: string;
  value: Box;
  header: { text: string; box: Box };
}

/**
 * Supply airflow from equipment schedules: a "(CFM)" column whose stacked
 * header includes "SUPPLY". Values only come from schedules; nothing is inferred.
 */
export function extractAirflow(words: Word[], pageCount = lastPage(words)): Airflow[] {
  const out: Airflow[] = [];
  for (let page = 1; page <= pageCount; page++) {
    const pageWords = words.filter((w) => w.page === page);
    if (pageWords.length < 5) continue;
    const pageLines = toLines(pageWords);
    const lh = lineHeight(pageLines);
    const sheet = sheetOf(pageWords) || `p. ${page}`;
    for (const hd of findHeaders(pageLines, EQUIP_KEYS, 'tag', [['mca', 'mocp']], lh)) {
      for (const cfm of hd.line.words.filter((w) => /^\(CFM\)$/i.test(w.text) && w.x0 >= hd.x0 && w.x1 <= hd.x1)) {
        const stack = pageLines
          .filter((l) => l.bottom <= cfm.top + 0.5 && l.top >= cfm.top - lh * 3.5)
          .flatMap((l) => l.words.filter((w) => w.x1 > cfm.x0 - lh && w.x0 < cfm.x1 + lh));
        const header = [...stack, cfm];
        if (!stack.some((w) => /^SUPPLY$/i.test(w.text))) continue;
        const headerQuote = { text: header.map((w) => w.text).join(' '), box: union(header) };
        for (const row of rowsUnder(hd, pageLines, (w) => tagFromDescription(w.text) !== null || /^[A-Z]{1,5}-[A-Z0-9]{1,3}$/.test(w.text), lh, Infinity)) {
          const v = row.filter((w) => /^\d[\d,]*$/.test(w.text) && Math.abs(cx(w) - cx(cfm)) < lh * 1.5).sort((a, b) => Math.abs(cx(a) - cx(cfm)) - Math.abs(cx(b) - cx(cfm)))[0];
          if (!v) continue;
          out.push({ tag: row[0]!.text.replace(/,$/, ''), cfm: Number(v.text.replace(/,/g, '')), sheet, value: union([v]), header: headerQuote });
        }
      }
    }
  }
  return out;
}
