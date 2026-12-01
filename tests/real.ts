import { readFileSync } from 'node:fs';
import { parseCsv } from '../src/core/csv.ts';
import type { Word } from '../src/core/pdfTables.ts';

// Real public bid documents only. Yavapai County HVAC Upgrades, Fair Street: word positions from
// sheets M2.00 (page 4) and E7.00 (page 35), and a hand transcription of both schedules checked
// against the sheets. Delcastle Technical High School HVAC renovations (Delaware): spec book pages.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

export const yavapaiWords = () => JSON.parse(fixture('yavapai-schedules.words.json')) as Word[];
export const yavapaiLabels = () => ({ mechanical: parseCsv(fixture('yavapai-mechanical-labels.csv')), panels: parseCsv(fixture('yavapai-panel-labels.csv')) });
/** Hand transcription of the MECHANICAL EQUIPMENT CONNECTION SCHEDULE on E6.00, typed from the rendered sheet. KW is filled black on the sheet, so it is left out. */
export const yavapaiConnectionLabels = () => parseCsv(fixture('yavapai-connection-labels.csv'));
/** Yavapai sheets M0.00 (page 2), M2.00 (4), E0.00 (24), E0.01 (25, legends) and E6.00 (34): general notes, schedule remarks, Division 26 sheet specifications and the connection schedule. */
export const yavapaiNoteWords = () => JSON.parse(fixture('yavapai-notes.words.json')) as Word[];
export const delcastleSpecPages = () => fixture('delcastle-spec-pages.txt');
