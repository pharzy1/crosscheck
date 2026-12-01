import { coordinate, type CoordinationResult } from './coordinate.ts';
import { draftRfis, type Rfi } from './rfi.ts';
import { parseMechanicalSchedule, parsePanelSchedules } from './schedules.ts';
import { noteMatrix, NOTE_ITEMS, smokeDetectorApplicability, type Applicability } from './drawingNotes.ts';
import type { Airflow, Provenance } from './pdfTables.ts';
import { crossCheck, type CrossFinding } from './threeDocs.ts';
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
  /** Electrical connection schedule rows (CONN_HEADER), and that schedule's notes on disconnects and conductors. */
  connections?: string[][];
  connectionNotes?: { disconnects?: SheetText[]; conductors?: SheetText[] };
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

/** Run every check on a bid set. `extraClaims` are readings a person accepted for unclear sentences. */
export function analyze(set: BidSet, extraClaims: ResponsibilityClaim[] = []): Analysis {
  const equipment = parseMechanicalSchedule(set.mechanical);
  const circuits = parsePanelSchedules(set.panels);
  const coordination = coordinate(equipment, circuits);
  const reading = extractResponsibilities(readSpecs(set.specs));
  const noteClaims = set.noteClaims ?? [];
  const claims = [...reading.claims, ...extraClaims, ...noteClaims];
  // Items the drawing notes talk about use the drawing-notes grid (it also finds roles no one is named for).
  const noteItems = new Set(noteClaims.map((c) => c.item));
  const specCells = responsibilityMatrix(claims.filter((c) => !noteItems.has(c.item)));
  const applicability = set.airflow ? smokeDetectorApplicability(noteClaims, set.airflow) : null;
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
    rfis: draftRfis(coordination.findings, cells, equipment, unclear, undefinedParties, questions, cross),
  };
}
