import { MECH_HEADER, PANEL_HEADER, toLines, type Box, type Extraction, type Provenance, type Word } from './pdfTables.ts';
import { canonicalTag } from './schedules.ts';

/**
 * Reading schedules with a model, without trusting the model.
 *
 * Real drawing sets lay schedules out every way imaginable, so a model reads
 * the page. But it never writes a value: it points at word IDs from the PDF's
 * own text layer, and this code rebuilds every value from those words. A cell
 * must be one contiguous phrase on the sheet, numbers must parse, tags must
 * look like tags. Anything that fails is rejected and shown, never used. The
 * rule is the same as for spec sentences: quote it or it doesn't count.
 */

/** Word IDs for one cell: indexes into the page's word list, in reading order. */
export type Cell = number[];

export interface EquipmentReading {
  tag: Cell;
  /** For condensing units listed per chassis: 1, 2, 3. The panel feeds them as TAG1, TAG2. */
  chassis: number | null;
  description: Cell;
  area: Cell;
  volts: Cell;
  phase: Cell;
  mca: Cell;
  mocp: Cell;
  rating: Cell;
  disconnect: Cell;
  remarks: Cell;
  /** Responsibility columns some electrical equipment schedules carry ("DIV. 23", "DIV. 26"). */
  furnish: Cell;
  install: Cell;
}

export interface CircuitReading {
  panel: Cell;
  system: Cell;
  circuit: Cell;
  description: Cell;
  breaker: Cell;
  poles: Cell;
  wire: Cell;
}

export interface PageReading {
  equipment: EquipmentReading[];
  circuits: CircuitReading[];
}

/** A value whose column couldn't be checked because the page has no header for it. Used, but listed. */
export interface Unverified {
  page: number;
  kind: 'equipment' | 'circuit';
  field: string;
  text: string;
}

export interface Rejected {
  page: number;
  kind: 'equipment' | 'circuit';
  reason: string;
  /** What the cell would have said, for showing the rejection. */
  text: string;
}

const isCircuitNumber = (t: string) => /^\d{1,3}(?:\s*[-,]\s*\d{1,3})*$/.test(t);

/**
 * Pages worth sending: those with a schedule header line, i.e. MCA and MOCP
 * on the same line, or a circuit column and a breaker column on the same
 * line. Abbreviation lists and general notes mention the words but not together.
 */
export function schedulePages(words: Word[], pageCount: number): number[] {
  const out: number[] = [];
  for (let p = 1; p <= pageCount; p++) {
    const lines = toLines(words.filter((w) => w.page === p)).map((l) => l.words.map((w) => w.text.toUpperCase()));
    const header = lines.some(
      (l) =>
        (l.includes('MCA') && l.some((t) => /^(MOCP|MOP|MFS)$/.test(t))) ||
        (l.some((t) => /^(CKT\.?|CKT#|CIRCUIT)$/.test(t)) && l.some((t) => /^(TRIP|BREAKER|POLES?|OCPD|ITEM|DESCRIPTION|LOAD)$/.test(t))) ||
        (l.includes('#') && l.filter((t) => t === 'ITEM').length >= 1 && l.some((t) => /^(A|B|C)$/.test(t))),
    );
    // Single-unit schedules written as a list: "MCA 46" on one line, "MOCP 70" on another.
    const listed = (k: RegExp) => lines.some((l) => l.some((t, i) => k.test(t) && /^\d+(\.\d+)?A?$/.test(l[i + 1] ?? '')));
    const header2 = listed(/^MCA$/) && listed(/^(MOCP|MOP)$/);
    if (header || header2) out.push(p);
    continue;
  }
  return out;
}

/**
 * The words of one page as the model and the verifier both see them: grouped
 * into lines (characters stored one at a time are rejoined), in reading order.
 * A word's ID is its index in this list.
 */
export function pageWordList(words: Word[], page: number): Word[] {
  return toLines(words.filter((w) => w.page === page)).flatMap((l) => l.words);
}

/**
 * The page as the model sees it: one text line per drawing line, each word
 * written as ID:text@x so columns can be inferred without seeing the image.
 */
export function pagePrompt(pageWords: Word[]): string {
  const lines: string[] = [];
  let lineTop = Number.NaN;
  let current: string[] = [];
  pageWords.forEach((w, i) => {
    if (Number.isNaN(lineTop) || Math.abs(w.top - lineTop) > (w.bottom - w.top) * 0.45) {
      if (current.length) lines.push(`y${Math.round(lineTop)}: ${current.join(' ')}`);
      lineTop = w.top;
      current = [];
    }
    current.push(`${i}:${w.text}@${Math.round(w.x0)}`);
  });
  if (current.length) lines.push(`y${Math.round(lineTop)}: ${current.join(' ')}`);
  return lines.join('\n');
}

function cellWords(cell: Cell, pageWords: Word[]): Word[] | string {
  if (cell.length === 0) return [];
  const ws: Word[] = [];
  for (const id of cell) {
    const w = pageWords[id];
    if (!w) return `word ${id} doesn't exist on this page`;
    ws.push(w);
  }
  if (new Set(cell).size !== cell.length) return 'a word is used twice';
  // One contiguous phrase: words on one line (or consecutive lines of a wrapped cell) with no other word between them.
  const sorted = [...ws].sort((a, b) => a.top - b.top || a.x0 - b.x0);
  const h = Math.max(...ws.map((w) => w.bottom - w.top));
  const top = sorted[0]!.top;
  const bottom = sorted.at(-1)!.bottom;
  if (bottom - top > h * 3.2) return 'the words are not next to each other';
  const x0 = Math.min(...ws.map((w) => w.x0));
  const x1 = Math.max(...ws.map((w) => w.x1));
  const intruder = pageWords.find((w) => !ws.includes(w) && w.x0 >= x0 - 0.5 && w.x1 <= x1 + 0.5 && w.top >= top - h * 0.3 && w.bottom <= bottom + h * 0.3);
  if (intruder) return `"${intruder.text}" sits inside the cited span`;
  return sorted;
}

const join = (ws: Word[]) => ws.map((w) => w.text).join(' ').replace(/\s+,/g, ',');

function union(ws: Word[], page: number): Box {
  return { page, x0: Math.min(...ws.map((w) => w.x0)), x1: Math.max(...ws.map((w) => w.x1)), top: Math.min(...ws.map((w) => w.top)), bottom: Math.max(...ws.map((w) => w.bottom)) };
}

const num = (s: string) => {
  const m = /\d+(?:\.\d+)?/.exec(s);
  return m ? Number(m[0]) : NaN;
};

// Circuit numbers are kept as written: on a panelboard "1" with 3 poles is 1-3-5, on a switchboard it is just 1.
const circuitAsWritten = (text: string) => text.replace(/\s+/g, '').replace(/,/g, '-');

const lineHeight = (w: Word) => w.bottom - w.top;
const cx = (w: Word) => (w.x0 + w.x1) / 2;

/**
 * The circuit numbers in the same column as `anchor`, one per line, top to bottom, in the unbroken run
 * of lines that holds it (a gap of more than 2.5 lines ends the run: that is another table).
 */
export function circuitColumn(anchor: Word, pageWords: Word[]): Word[] {
  const h = lineHeight(anchor);
  const inCol = pageWords
    .filter((w) => /^\d{1,3}$/.test(w.text) && Math.abs(cx(w) - cx(anchor)) <= Math.max(anchor.x1 - anchor.x0, w.x1 - w.x0) / 2 + h * 0.6)
    .sort((a, b) => a.top - b.top);
  const lines: Word[] = [];
  for (const w of inCol) if (!lines.length || w.top - lines.at(-1)!.top > h * 0.5) lines.push(w);
  const i = lines.indexOf(lines.find((w) => Math.abs(w.top - anchor.top) < h * 0.5)!);
  if (i < 0) return [anchor];
  let a = i;
  let b = i;
  while (a > 0 && lines[a]!.top - lines[a - 1]!.top < h * 2.5) a--;
  while (b < lines.length - 1 && lines[b + 1]!.top - lines[b]!.top < h * 2.5) b++;
  return lines.slice(a, b + 1);
}

/**
 * How circuit numbers advance down one column, inferred from the column itself: the most common
 * difference between neighbouring numbers among its first six. 2 on a two-sided panelboard
 * (odd numbers left, even right), 1 on a panel or switchboard numbered in plain sequence.
 */
export function circuitStep(column: Word[]): number | null {
  const n = column.slice(0, 6).map((w) => Number(w.text));
  const diffs = n.slice(1).map((x, k) => x - n[k]!).filter((d) => d > 0);
  if (!diffs.length) return null;
  const count = new Map<number, number>();
  for (const d of diffs) count.set(d, (count.get(d) ?? 0) + 1);
  return [...count].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]![0];
}

/**
 * A multi-pole breaker on a panelboard spans one line per pole, and only its first line carries the
 * description and breaker: "1 FC-D-6, … 40 A 3", then "3 -- -- --", then "5 -- -- --". When the model
 * cites only the first number, follow the column down: each next line must hold the next number in
 * the column's own step, with nothing but dashes (or nothing) under the row's description, breaker
 * and poles. A cell whose next line is a row of its own (a switchboard) is kept as cited. Returns null
 * when the continuation lines start but stop short of the poles, or skip a number.
 */
function completeCircuit(got: Record<string, Word[]>, poles: number, pageWords: Word[]): Word[] | null {
  const first = got.circuit!;
  if (poles <= 1 || first.length !== 1 || !/^\d{1,3}$/.test(first[0]!.text)) return first;
  const column = circuitColumn(first[0]!, pageWords);
  const step = circuitStep(column);
  if (!step) return first;
  const h = lineHeight(first[0]!);
  const spans = (['description', 'breaker', 'poles'] as const).filter((k) => got[k]?.length).map((k) => ({ x0: Math.min(...got[k]!.map((w) => w.x0)), x1: Math.max(...got[k]!.map((w) => w.x1)) }));
  const out = [first[0]!];
  let at = column.indexOf(first[0]!);
  while (out.length < poles) {
    const next = column[++at];
    const under = next ? pageWords.filter((w) => w !== next && Math.abs(w.top - next.top) < h * 0.5 && spans.some((s) => w.x1 > s.x0 - h * 0.5 && w.x0 < s.x1 + h * 0.5)) : [];
    // The next line is a row of its own (a switchboard: one number per breaker, whatever the poles), or the table ends.
    if (!next || under.some((w) => !/^-+$/.test(w.text))) return out.length === 1 ? first : null;
    if (Number(next.text) !== Number(out.at(-1)!.text) + step) return null;
    out.push(next);
  }
  return out;
}

/** Column headers by kind. Fields that are checked, plus neighbours they could be confused with. */
const HEADER_KINDS: [string, RegExp][] = [
  ['mca', /^MCA$/i],
  ['mocp', /^(MOCP|MOP|MFS)$/i],
  ['volts', /^(V\/PH\/HZ|V\/PH|VOLTS?|VOLTAGE)$/i],
  ['phase', /^(PH|PHASES?|Ø)$/i],
  ['breaker', /^(TRIP|BREAKER|OCPD|AMPS?)$/i],
  ['poles', /^(POLES?|P)$/i],
  ['circuit', /^(CKT\.?|CKT#|CIRCUIT)$/i],
  ['frame', /^FRAME$/i],
  // Not "VA" or "A": schedules print those as units after every value.
  ['load', /^(KVA|KW|HP|FLA|RLA)$/i],
  ['disconnect', /^(DISC\.?|DISCONNECT|DISC\/FUSE\/POLES)$/i],
  ['wire', /^(WIRE|CONDUCTORS?)$/i],
];
/** Fields that are checked against their column, and the header kinds that count for each (V/PH/HZ heads both volts and phase). */
const CHECKED: Record<string, string[]> = { mca: ['mca'], mocp: ['mocp'], volts: ['volts'], phase: ['phase', 'volts'], breaker: ['breaker'], poles: ['poles'] };

interface Header {
  kind: string;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
}

/**
 * The page's own column headers: words that name a column, plus headers set
 * vertically one letter per line ("C","K","T","#" above each other reads CKT#),
 * as two-sided panelboards often are.
 */
export function pageHeaders(pageWords: Word[]): Header[] {
  const out: Header[] = [];
  const kindOf = (t: string) => HEADER_KINDS.find(([, re]) => re.test(t.replace(/:$/, '')))?.[0];
  for (const w of pageWords) {
    const k = kindOf(w.text);
    if (k && w.text.length > 1) out.push({ kind: k, x0: w.x0, x1: w.x1, top: w.top, bottom: w.bottom });
  }
  // Letters stacked in one narrow column, top to bottom. A stack can also pick up a stray letter from a row above ("R" notes),
  // so any run of its letters that spells a header counts.
  const stacks: { cx: number; bottom: number; letters: Word[] }[] = [];
  for (const c of pageWords.filter((w) => w.text.length === 1).sort((a, b) => a.top - b.top)) {
    const cx = (c.x0 + c.x1) / 2;
    const h = c.bottom - c.top;
    const s = stacks.find((k) => Math.abs(k.cx - cx) < h * 0.4 && c.top - k.bottom < h * 0.4 && c.top > k.bottom - h * 0.5);
    if (s) {
      s.letters.push(c);
      s.bottom = c.bottom;
    } else stacks.push({ cx, bottom: c.bottom, letters: [c] });
  }
  for (const s of stacks) {
    const L = s.letters;
    for (let i = 0; i < L.length; i++) {
      for (let j = L.length; j >= i + 2; j--) {
        const k = kindOf(L.slice(i, j).map((w) => w.text).join(''));
        if (!k) continue;
        const ws = L.slice(i, j);
        out.push({ kind: k, x0: Math.min(...ws.map((w) => w.x0)), x1: Math.max(...ws.map((w) => w.x1)), top: ws[0]!.top, bottom: ws.at(-1)!.bottom });
        i = j - 1;
        break;
      }
    }
  }
  return out;
}

/**
 * Row and column coherence for one row of cells. Row: every non-empty cell
 * overlaps the anchor cell's line band (a wrapped cell may run onto the next
 * lines, but must touch the band). Column: each checked field sits closest to
 * a header of its own kind in the nearest header row above. Returns the
 * problem, if any, and the fields whose column couldn't be checked.
 */
function coherence(got: Record<string, Word[]>, anchor: string, skip: string[], headers: Header[]): { problem: string | null; unverified: string[] } {
  const a = got[anchor] ?? [];
  if (a.length === 0) return { problem: null, unverified: [] };
  const h = Math.max(...a.map((w) => w.bottom - w.top));
  const top = Math.min(...a.map((w) => w.top)) - h * 0.3;
  const bottom = Math.max(...a.map((w) => w.bottom)) + h * 0.3;
  for (const [k, ws] of Object.entries(got)) {
    if (k === anchor || skip.includes(k) || ws.length === 0) continue;
    if (!ws.some((w) => w.bottom > top && w.top < bottom)) return { problem: `row: ${k} "${join(ws)}" is not on the same line as ${anchor} "${join(a)}"`, unverified: [] };
  }
  const unverified: string[] = [];
  for (const [k, kinds] of Object.entries(CHECKED)) {
    const ws = got[k];
    if (!ws || ws.length === 0) continue;
    const above = headers.filter((x) => kinds.includes(x.kind) && x.bottom <= top + h * 0.3);
    if (above.length === 0) {
      unverified.push(k);
      continue;
    }
    // The header row this table uses: the nearest header of this kind above the row, with the headers set around it.
    const nearest = above.reduce((p, x) => (x.bottom > p.bottom ? x : p));
    const group = headers.filter((x) => x.bottom <= top + h * 0.3 && Math.abs(x.top - nearest.top) < h * 3.5);
    const cx = (Math.min(...ws.map((w) => w.x0)) + Math.max(...ws.map((w) => w.x1))) / 2;
    const closest = group.reduce((p, x) => (Math.abs((x.x0 + x.x1) / 2 - cx) < Math.abs((p.x0 + p.x1) / 2 - cx) ? x : p));
    if (!kinds.includes(closest.kind)) return { problem: `column: ${k} "${join(ws)}" sits under a ${closest.kind.toUpperCase()} header, not ${kinds[0]!.toUpperCase()}`, unverified: [] };
  }
  return { problem: null, unverified };
}

/**
 * Turn a model's reading of one page into schedule rows, checking every cell
 * against the page. Returns the rows that passed and the reasons for the rest.
 */
export function verifyReading(reading: PageReading, pageWords: Word[], page: number, sheet: string) {
  const mechanical: string[][] = [];
  const panels: string[][] = [];
  const provenance: Record<string, Provenance> = {};
  const rejected: Rejected[] = [];
  const unverified: Unverified[] = [];
  /** Multi-pole circuits whose remaining circuit numbers couldn't be found below the cited one. Kept as cited. */
  const incomplete: Unverified[] = [];
  const headers = pageHeaders(pageWords);

  for (const r of reading.equipment) {
    const got: Record<string, Word[]> = {};
    let problem: string | null = null;
    for (const [k, cell] of Object.entries(r) as [keyof EquipmentReading, Cell | number | null][]) {
      if (k === 'chassis') continue;
      const ws = cellWords(cell as Cell, pageWords);
      if (typeof ws === 'string') {
        problem = `${k}: ${ws}`;
        break;
      }
      got[k] = ws;
    }
    const text = (k: string) => join(got[k] ?? []);
    const preview = `${text('tag')} ${text('volts')} MCA ${text('mca')} MOCP ${text('mocp')}`;
    if (!problem) {
      if (!/^[A-Z]{1,6}[-\s]?[A-Z0-9]/i.test(text('tag')) && !/^\d+(?:\.\d+)?$/.test(text('tag'))) problem = `tag "${text('tag')}" doesn't look like an equipment tag`;
      else if (!/\d{3}/.test(text('volts'))) problem = `volts "${text('volts')}" has no voltage in it`;
      else if (text('mca') && !Number.isFinite(num(text('mca')))) problem = `MCA "${text('mca')}" isn't a number`;
      else if (text('mocp') && !Number.isFinite(num(text('mocp')))) problem = `MOCP "${text('mocp')}" isn't a number`;
    }
    if (!problem) {
      const c = coherence(got, 'tag', [], headers);
      problem = c.problem;
      if (!problem) unverified.push(...c.unverified.map((field) => ({ page, kind: 'equipment' as const, field, text: `${text('tag')} ${field} "${text(field)}"` })));
    }
    if (problem) {
      rejected.push({ page, kind: 'equipment', reason: problem, text: preview });
      continue;
    }
    const voltsText = text('volts');
    const vph = /(\d{3}(?:\/\d{3})?)\s*V?\s*[-/]\s*([13])\b/.exec(voltsText);
    const volts = vph ? vph[1]! : /\d{3}(?:\/\d{3})?/.exec(voltsText)![0];
    const phase = text('phase') ? String(num(text('phase'))) : vph ? vph[2]! : '';
    if (!phase) {
      rejected.push({ page, kind: 'equipment', reason: 'no phase given', text: preview });
      continue;
    }
    // A cell may name two tags ("DAH-1602 / DHP-1602": indoor and outdoor unit on one circuit); keep the first as the tag.
    const tagText = text('tag').split(/\s*\/\s*/)[0]!.trim();
    const tag = `${tagText}${r.chassis ? String(r.chassis) : ''}`;
    const key = `eq:${canonicalTag(tag)}`;
    if (provenance[key]) continue;
    const resp = [text('furnish') && `furnished by ${text('furnish')}`, text('install') && `installed by ${text('install')}`].filter(Boolean).join(', ');
    mechanical.push([
      tag,
      text('description'),
      text('area'),
      volts,
      phase,
      text('mca') ? String(num(text('mca'))) : '',
      text('mocp') ? String(num(text('mocp'))) : '',
      text('rating'),
      text('disconnect'),
      sheet,
      [r.chassis ? `Chassis ${r.chassis} of ${tagText}` : '', text('remarks'), resp].filter(Boolean).join('; '),
    ]);
    const all = Object.values(got).flat();
    const fields: Record<string, Box> = {};
    for (const [k, label] of [['tag', 'Tag'], ['mca', 'MCA'], ['mocp', 'MOCP'], ['volts', 'Volts']] as const) if (got[k]?.length) fields[label] = union(got[k]!, page);
    provenance[key] = { sheet, page, row: union(all, page), fields };
  }

  for (const r of reading.circuits) {
    const got: Record<string, Word[]> = {};
    let problem: string | null = null;
    for (const [k, cell] of Object.entries(r) as [keyof CircuitReading, Cell][]) {
      const ws = cellWords(cell, pageWords);
      if (typeof ws === 'string') {
        problem = `${k}: ${ws}`;
        break;
      }
      got[k] = ws;
    }
    const text = (k: string) => join(got[k] ?? []);
    const preview = `${text('panel')} ckt ${text('circuit')} ${text('description')} ${text('breaker')}`;
    if (!problem) {
      if (!text('panel')) problem = 'no panel name';
      else if (!isCircuitNumber(text('circuit'))) problem = `circuit "${text('circuit')}" isn't a circuit number`;
      else if (!Number.isFinite(num(text('breaker')))) problem = `breaker "${text('breaker')}" isn't a number`;
      else if (!text('description')) problem = 'no description';
    }
    if (!problem) {
      // Two-sided panelboards: each half is its own row, anchored on its own circuit number. Panel name and system are headings, not row cells.
      const c = coherence(got, 'circuit', ['panel', 'system'], headers);
      problem = c.problem;
      if (!problem) unverified.push(...c.unverified.map((field) => ({ page, kind: 'circuit' as const, field, text: `${text('panel')} ${text('circuit')} ${field} "${text(field)}"` })));
    }
    if (problem) {
      rejected.push({ page, kind: 'circuit', reason: problem, text: preview });
      continue;
    }
    const poles = Number.isFinite(num(text('poles'))) ? num(text('poles')) : 1;
    const panel = text('panel').replace(/^(PANEL|PANELBOARD|SWITCHBOARD)\s+/i, '').toUpperCase();
    // Every added number is a word on the sheet; a cell that can't be completed is kept as cited and listed.
    const completed = completeCircuit(got, poles, pageWords);
    if (!completed) incomplete.push({ page, kind: 'circuit', field: 'circuit', text: `${panel} ckt ${text('circuit')} (${poles} poles): the lines below don't hold the rest of the circuit numbers` });
    const circuit = completed && completed !== got.circuit ? completed.map((w) => w.text).join('-') : circuitAsWritten(text('circuit'));
    if (completed) got.circuit = completed;
    const key = `ckt:${panel}:${circuit}`;
    if (provenance[key]) continue;
    panels.push([panel, sheet, text('system'), circuit, text('description'), String(num(text('breaker'))), String(poles), text('wire'), '']);
    const all = Object.values(got).flat().filter((w) => !got.panel!.includes(w) && !got.system!.includes(w));
    const fields: Record<string, Box> = {};
    for (const [k, label] of [['description', 'Description'], ['breaker', 'Breaker'], ['poles', 'Poles'], ['wire', 'Wire']] as const) if (got[k]?.length) fields[label] = union(got[k]!, page);
    provenance[key] = { sheet, page, row: union(all.length ? all : got.description!, page), fields };
  }

  return { mechanical, panels, provenance, rejected, unverified, incomplete };
}

/** Combine verified page readings into the same shape the layout reader produces. */
export function combineReadings(pages: { page: number; sheet: string; mechanical: string[][]; panels: string[][]; provenance: Record<string, Provenance> }[], pageCount: number): Extraction {
  const mechanical = [MECH_HEADER, ...pages.flatMap((p) => p.mechanical)];
  const panels = [PANEL_HEADER, ...pages.flatMap((p) => p.panels)];
  const provenance = Object.assign({}, ...pages.map((p) => p.provenance)) as Record<string, Provenance>;
  const tables = pages.flatMap((p) => [
    ...(p.mechanical.length ? [{ kind: 'equipment' as const, title: 'Equipment schedule (read by AI, verified)', sheet: p.sheet, page: p.page, rows: p.mechanical.length }] : []),
    ...[...new Set(p.panels.map((r) => r[0]!))].map((name) => ({ kind: 'panel' as const, title: `Panel ${name} (read by AI, verified)`, sheet: p.sheet, page: p.page, rows: p.panels.filter((r) => r[0] === name).length })),
  ]);
  return { mechanical, panels, provenance, tables, pages: pageCount, imageOnlyPages: [] };
}
