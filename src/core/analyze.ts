import { coordinate, type CoordinationResult } from './coordinate.ts';
import { draftRfis, type Rfi } from './rfi.ts';
import { parseMechanicalSchedule, parsePanelSchedules } from './schedules.ts';
import { noteMatrix, NOTE_ITEMS } from './drawingNotes.ts';
import { extractResponsibilities, readSpecs, responsibilityMatrix } from './specs.ts';
import type { Equipment, ResponsibilityCell, ResponsibilityClaim, UndefinedParty, UnclearSentence } from './types.ts';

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
}

export interface Analysis {
  equipment: Equipment[];
  coordination: CoordinationResult;
  claims: ResponsibilityClaim[];
  cells: ResponsibilityCell[];
  unclear: UnclearSentence[];
  undefinedParties: UndefinedParty[];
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
  const noteCells = noteMatrix(claims.filter((c) => noteItems.has(c.item)));
  const order = NOTE_ITEMS.map((i) => i.item);
  const cells = [...specCells, ...noteCells].sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item));
  const undefinedParties = set.undefinedParties ?? [];
  const resolved = new Set(extraClaims.map((c) => `${c.item}\u0000${c.source.text}`));
  const unclear = reading.unclear.filter((u) => !resolved.has(`${u.item}\u0000${u.source.text}`));
  return { equipment, coordination, claims, cells, unclear, undefinedParties, rfis: draftRfis(coordination.findings, cells, equipment, unclear, undefinedParties) };
}
