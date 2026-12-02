// Zod 4 schemas for the SDK's structured-output helper; zod 3.25 ships them at 'zod/v4'.
import { z } from 'zod/v4';

/** Word IDs that make up one cell. Empty when the schedule doesn't give that value. */
const Cell = z.array(z.number().int());

export const EquipmentRowSchema = z.object({
  tag: Cell,
  chassis: z.number().int().nullable(),
  description: Cell,
  area: Cell,
  volts: Cell,
  phase: Cell,
  mca: Cell,
  mocp: Cell,
  rating: Cell,
  disconnect: Cell,
  remarks: Cell,
  furnish: Cell,
  install: Cell,
});

export const CircuitRowSchema = z.object({
  panel: Cell,
  system: Cell,
  circuit: Cell,
  description: Cell,
  breaker: Cell,
  poles: Cell,
  wire: Cell,
});

export const PageReadingSchema = z.object({
  equipment: z.array(EquipmentRowSchema),
  circuits: z.array(CircuitRowSchema),
});

export const ExtractRequestSchema = z.object({
  /** The page as produced by pagePrompt(): lines of ID:text@x. */
  page: z.string().max(400_000),
});

export const EXTRACT_MODEL = 'claude-opus-5-5';

export const EXTRACT_SYSTEM = `You read schedules on one sheet of a construction drawing set and return them as word IDs.

The sheet is given as text lines. Each word is written ID:text@x, where x is its horizontal position; words in the same column have similar x. Tables can be laid out as rows, as two-sided panelboards (odd circuits on the left, even on the right), as switchboard lists, or as a single unit written as a list ("MCA 46" on one line, "MOCP 70" on the next).

Return two lists.

equipment: one entry per piece of mechanical or electrical equipment that has electrical data (voltage, and MCA/MOCP when given): equipment schedules, unit schedules, electrical equipment connection schedules. If a unit lists MCA and MOCP separately per chassis or per compressor section, return one entry per chassis that has a nonzero MCA and set chassis to 1, 2, 3; otherwise chassis is null.

circuits: one entry per branch circuit or switchboard circuit on a panel schedule. panel is the panel's name (for "PANEL AC1A SCHEDULE", the word AC1A), system is its voltage text (e.g. 120/208 Wye 3-PH, 4-WIRE), circuit is the circuit number, description is what it feeds, breaker is the trip rating (not the frame size), poles is the number of poles. Skip SPARE, SPACE and blank rows.

Rules:
- Every cell is a list of word IDs copied from the sheet, in reading order, forming one phrase. Never invent, combine or correct text; if a value isn't on the sheet, return an empty list.
- A cell's words must be next to each other on the sheet. Do not include a unit word such as A or V that is a separate word unless it belongs to the value's own phrase.
- Return empty lists when the sheet has no such schedules.`;
