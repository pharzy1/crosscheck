import { coordinate, type ConnectionContext, type CoordinationResult } from './coordinate.ts';
import { parseAmpacityBasis } from './electrical.ts';
import { draftRfis, type Rfi } from './rfi.ts';
import { canonicalTag } from './schedules.ts';
import { parseMechanicalSchedule, parsePanelSchedules } from './schedules.ts';
import { noteMatrix, NOTE_ITEMS, smokeDetectorApplicability, type Applicability, type NotedAirflow } from './drawingNotes.ts';
import type { Airflow, Provenance } from './pdfTables.ts';
import { crossCheck, parseConnections, type CrossFinding } from './threeDocs.ts';
import { extractResponsibilities, readSpecs, responsibilityMatrix } from './specs.ts';
import type { Equipment, NoteQuestion, ResponsibilityCell, ResponsibilityClaim, SheetText, UndefinedParty, UnclearSentence } from './types.ts';

export interface BidSet {
  /** Mechanical equipment schedule rows, from CSV or Excel. */
  mechanical: string[][];
  /** Panel schedule rows, one per branch circuit. */
  panels: string[][];
  /** Specification text with "--- page N ---" markers. */
  specs: string;
  /** Responsibility claims read from drawing notes, each quoted from its sheet (see drawingNotes.ts). */
  noteClaims?: ResponsibilityClaim[];
  /** Trades the drawing notes name but never assign work to. */
  undefinedParties?: UndefinedParty[];
  /** Responsibilities no sheet assigns, and things to confirm, from the drawing notes. */
  noteQuestions?: NoteQuestion[];
  /** Where the sheets define "provide"; null when they don't. */
  provideDefinition?: SheetText | null;
  /** Supply airflow read from the equipment schedules. */
  airflow?: Airflow[];
  /** Airflow stated in notes for tagged units, with what shows them in scope. */
  notedAirflow?: NotedAirflow[];
  /** Electrical connection schedule rows (CONN_HEADER), and that schedule's notes on disconnects and conductors. */
  connections?: string[][];
  connectionNotes?: { disconnects?: SheetText[]; conductors?: SheetText[]; wireHeader?: SheetText; circuitMarks?: Record<string, SheetText[]>; reuse?: SheetText[] };
  /** Boxes of schedule rows read from PDFs, keyed "eq:", "ckt:" and "conn:". */
  provenance?: Record<string, Provenance & { doc?: number }>;
}

export interface Analysis {
  equipment: Equipment[];
  coordination: CoordinationResult;
  claims: ResponsibilityClaim[];
  cells: ResponsibilityCell[];
  unclear: UnclearSentence[];
  undefinedParties: UndefinedParty[];
  questions: NoteQuestion[];
  /** Whether the duct smoke detector note applies to any scheduled unit, from scheduled airflow. */
  applicability: Applicability | null;
  /** Mechanical schedule vs electrical connection schedule vs panel schedules. Kept apart from the coordination findings. */
  cross: CrossFinding[];
  rfis: Rfi[];
}

/** Add each unit's rows on the equipment, connection and panel schedules to the RFIs about it, so every document can be opened at the right place. */
function withRows(rfis: Rfi[], set: BidSet, circuits: ReturnType<typeof parsePanelSchedules>, equipment: Equipment[]): Rfi[] {
  const prov = set.provenance;
  if (!prov) return rfis;
  return rfis.map((r) => {
    const rows: SheetText[] = [];
    // MCA and MOCP values the RFI already quotes, by sheet.
    const cited = new Map<string, Set<string>>();
    for (const c of r.cites) {
      const m = /^(MCA|MOCP)\b/.exec(c.text);
      if (m) cited.set(c.sheet, (cited.get(c.sheet) ?? new Set()).add(m[1]!));
    }
    for (const t of r.tags?.length ? r.tags : ['']) {
      const k = canonicalTag(t);
      const keys = !t ? [] : [`eq:${k}`, `conn:${k}`, ...circuits.filter((c) => c.tags.some((x) => canonicalTag(x) === k)).map((c) => `ckt:${c.panel}:${c.circuit}`)];
      if (t === (r.tags?.[0] ?? '')) keys.push(...(r.circuits ?? []).map((c) => `ckt:${c.replace(' ', ':')}`));
      for (const key of keys) {
        const p = prov[key];
        if (!p) continue;
        const chassis = /^Chassis (\d+) of (\S+)/.exec(equipment.find((e) => canonicalTag(e.tag) === k)?.remarks ?? '');
        const what = key.startsWith('ckt:')
          ? `panel ${key.slice(4).replace(':', ' circuit ')}`
          : key.startsWith('eq:')
            ? `${t} on the equipment schedule${chassis ? ` (row ${chassis[2]}, chassis ${chassis[1]})` : ''}`
            : `${t} on the connection schedule`;
        rows.push({ text: what, box: p.row, sheet: p.sheet, where: `${p.sheet} ${what}`, doc: p.doc, row: true });
        // The cells of this row the RFI rests on: every field it cites on this sheet (MCA, MOCP...), for each unit, so all chassis are boxed.
        if (!key.startsWith('ckt:')) {
          for (const name of cited.get(p.sheet) ?? []) {
            const b = p.fields[name];
            const value = key.startsWith('eq:') ? equipment.find((e) => canonicalTag(e.tag) === k)?.[name === 'MCA' ? 'mca' : 'mocp'] : connRow(set, k, name);
            if (b && value != null && value !== '') rows.push({ text: `${t} ${name} ${value}`, box: b, sheet: p.sheet, where: `${p.sheet} ${t} ${name}`, doc: p.doc });
          }
        }
        if (key.startsWith('ckt:') && p.fields.Breaker) rows.push({ text: `breaker ${circuits.find((c) => `ckt:${c.panel}:${c.circuit}` === key)?.breaker ?? ''} A`, box: p.fields.Breaker, sheet: p.sheet, where: `${p.sheet} panel ${key.slice(4).replace(':', ' circuit ')} breaker`, doc: p.doc });
      }
    }
    const seen = new Set<string>();
    const cites = [...rows, ...r.cites].filter((c) => {
      const k = `${c.box.page}:${Math.round(c.box.x0)}:${Math.round(c.box.top)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { ...r, cites };
  });
}

/** A connection schedule row's MCA or MOCP for a unit, as written. */
function connRow(set: BidSet, k: string, name: string): string | undefined {
  const rows = set.connections;
  if (!rows) return undefined;
  const at = rows[0]!.indexOf(name);
  const tag = rows[0]!.indexOf('Tag');
  return rows.slice(1).find((r) => canonicalTag(r[tag] ?? '') === k)?.[at];
}

/** What the electrical connection schedule adds to the coordination check, when the set has one. */
function connectionContext(set: BidSet): ConnectionContext | undefined {
  if (!set.connections || set.connections.length < 2) return undefined;
  const n = set.connectionNotes ?? {};
  const basisQuote = n.conductors?.[0];
  const basis = basisQuote ? parseAmpacityBasis(basisQuote.text) : null;
  return {
    rows: parseConnections(set.connections),
    disconnectNote: n.disconnects?.[0],
    wireHeader: n.wireHeader,
    basis: basis && basisQuote ? { basis, quote: basisQuote } : undefined,
    circuitMarks: n.circuitMarks,
    reuseNotes: n.reuse,
  };
}

/** Run every check on a bid set. `extraClaims` are readings a person accepted for unclear sentences. */
export function analyze(set: BidSet, extraClaims: ResponsibilityClaim[] = []): Analysis {
  const equipment = parseMechanicalSchedule(set.mechanical);
  const circuits = parsePanelSchedules(set.panels);
  const coordination = coordinate(equipment, circuits, connectionContext(set));
  const reading = extractResponsibilities(readSpecs(set.specs));
  const noteClaims = set.noteClaims ?? [];
  const claims = [...reading.claims, ...extraClaims, ...noteClaims];
  // Items the drawing notes talk about use the drawing-notes grid (it also finds roles no one is named for).
  const noteItems = new Set(noteClaims.map((c) => c.item));
  const specCells = responsibilityMatrix(claims.filter((c) => !noteItems.has(c.item)));
  const applicability = set.airflow ? smokeDetectorApplicability(noteClaims, set.airflow, set.notedAirflow ?? []) : null;
  const noteCells = noteMatrix(claims.filter((c) => noteItems.has(c.item)), { provide: set.provideDefinition ?? null, applicability });
  const order = NOTE_ITEMS.map((i) => i.item);
  const cells = [...specCells, ...noteCells].sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item));
  const undefinedParties = set.undefinedParties ?? [];
  const resolved = new Set(extraClaims.map((c) => `${c.item}\u0000${c.source.text}`));
  const unclear = reading.unclear.filter((u) => !resolved.has(`${u.item}\u0000${u.source.text}`));
  const questions = set.noteQuestions ?? [];
  const cross = set.connections ? crossCheck({ mechanical: set.mechanical, panels: set.panels, connections: set.connections, provenance: set.provenance, notes: set.connectionNotes }) : [];
  return {
    equipment,
    coordination,
    claims,
    cells,
    unclear,
    undefinedParties,
    questions,
    applicability,
    cross,
    rfis: withRows(draftRfis(coordination.findings, cells, equipment, unclear, undefinedParties, questions, cross, { connections: set.connections ? parseConnections(set.connections) : undefined, circuits }), set, circuits, equipment),
  };
}
