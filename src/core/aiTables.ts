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

/**
 * Turn a model's reading of one page into schedule rows, checking every cell
 * against the page. Returns the rows that passed and the reasons for the rest.
 */
export function verifyReading(reading: PageReading, pageWords: Word[], page: number, sheet: string) {
  const mechanical: string[][] = [];
  const panels: string[][] = [];
  const provenance: Record<string, Provenance> = {};
  const rejected: Rejected[] = [];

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
    if (problem) {
      rejected.push({ page, kind: 'circuit', reason: problem, text: preview });
      continue;
    }
    const poles = Number.isFinite(num(text('poles'))) ? num(text('poles')) : 1;
    const panel = text('panel').replace(/^(PANEL|PANELBOARD|SWITCHBOARD)\s+/i, '').toUpperCase();
    const circuit = circuitAsWritten(text('circuit'));
    const key = `ckt:${panel}:${circuit}`;
    if (provenance[key]) continue;
    panels.push([panel, sheet, text('system'), circuit, text('description'), String(num(text('breaker'))), String(poles), text('wire'), '']);
    const all = Object.values(got).flat().filter((w) => !got.panel!.includes(w) && !got.system!.includes(w));
    const fields: Record<string, Box> = {};
    for (const [k, label] of [['description', 'Description'], ['breaker', 'Breaker'], ['poles', 'Poles'], ['wire', 'Wire']] as const) if (got[k]?.length) fields[label] = union(got[k]!, page);
    provenance[key] = { sheet, page, row: union(all.length ? all : got.description!, page), fields };
  }

  return { mechanical, panels, provenance, rejected };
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
