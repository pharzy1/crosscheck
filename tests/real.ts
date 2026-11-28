import { readFileSync } from 'node:fs';
import { parseCsv } from '../src/core/csv.ts';
import type { Word } from '../src/core/pdfTables.ts';

// Real public bid documents only. Yavapai County HVAC Upgrades, Fair Street: word positions from
// sheets M2.00 (page 4) and E7.00 (page 35), and a hand transcription of both schedules checked
// against the sheets. Delcastle Technical High School HVAC renovations (Delaware): spec book pages.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

export const yavapaiWords = () => JSON.parse(fixture('yavapai-schedules.words.json')) as Word[];
export const yavapaiLabels = () => ({ mechanical: parseCsv(fixture('yavapai-mechanical-labels.csv')), panels: parseCsv(fixture('yavapai-panel-labels.csv')) });
export const delcastleSpecPages = () => fixture('delcastle-spec-pages.txt');
