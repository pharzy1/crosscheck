import { coordinate, type CoordinationResult } from './coordinate.ts';
import { draftRfis, type Rfi } from './rfi.ts';
import { parseMechanicalSchedule, parsePanelSchedules } from './schedules.ts';
import { extractResponsibilities, readSpecs, responsibilityMatrix } from './specs.ts';
import type { Equipment, ResponsibilityCell, ResponsibilityClaim, UnclearSentence } from './types.ts';

export interface BidSet {
  /** Mechanical equipment schedule rows, from CSV or Excel. */
  mechanical: string[][];
  /** Panel schedule rows, one per branch circuit. */
  panels: string[][];
  /** Specification text with "--- page N ---" markers. */
  specs: string;
}

export interface Analysis {
  equipment: Equipment[];
  coordination: CoordinationResult;
  claims: ResponsibilityClaim[];
  cells: ResponsibilityCell[];
  unclear: UnclearSentence[];
  rfis: Rfi[];
}

/** Run every check on a bid set. `extraClaims` are readings a person accepted for unclear sentences. */
export function analyze(set: BidSet, extraClaims: ResponsibilityClaim[] = []): Analysis {
  const equipment = parseMechanicalSchedule(set.mechanical);
  const circuits = parsePanelSchedules(set.panels);
  const coordination = coordinate(equipment, circuits);
  const reading = extractResponsibilities(readSpecs(set.specs));
  const claims = [...reading.claims, ...extraClaims];
  const cells = responsibilityMatrix(claims);
  const resolved = new Set(extraClaims.map((c) => `${c.item}\u0000${c.source.text}`));
  const unclear = reading.unclear.filter((u) => !resolved.has(`${u.item}\u0000${u.source.text}`));
  return { equipment, coordination, claims, cells, unclear, rfis: draftRfis(coordination.findings, cells, equipment, unclear) };
}
