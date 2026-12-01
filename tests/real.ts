import { readFileSync } from 'node:fs';
import { parseCsv } from '../src/core/csv.ts';
import type { Word } from '../src/core/pdfTables.ts';
import { readSheets } from '../src/core/readSheets.ts';

// Real public bid documents only. Yavapai County HVAC Upgrades, Fair Street: word positions from
// sheets M2.00 (page 4) and E7.00 (page 35), and a hand transcription of both schedules checked
// against the sheets. Delcastle Technical High School HVAC renovations (Delaware): spec book pages.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

export const yavapaiWords = () => JSON.parse(fixture('yavapai-schedules.words.json')) as Word[];
export const yavapaiLabels = () => ({ mechanical: parseCsv(fixture('yavapai-mechanical-labels.csv')), panels: parseCsv(fixture('yavapai-panel-labels.csv')) });
/** Hand transcription of the MECHANICAL EQUIPMENT CONNECTION SCHEDULE on E6.00, typed from the rendered sheet. KW is filled black on the sheet, so it is left out. */
export const yavapaiConnectionLabels = () => parseCsv(fixture('yavapai-connection-labels.csv'));
/** Yavapai sheets M0.00 (p. 2), M2.00 (4), MD1.11 (9), M3.11 (13), E0.00 (24), E0.01 (25), E4.01–E4.03 (30–32), E4.11 (33), E6.00 (34) and E7.00 (35), unaltered: notes, legends, plans, schedules. */
export const yavapaiNoteWords = () => JSON.parse(fixture('yavapai-notes.words.json')) as Word[];
export const delcastleSpecPages = () => fixture('delcastle-spec-pages.txt');

/** Everything Crosscheck reads from those sheets, as the app reads it. */
export const yavapaiSet = () => readSheets(yavapaiNoteWords(), 39).set;
