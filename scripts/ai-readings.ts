// Freeze the AI reader's verified Yavapai readings into results/, for the static demo (which makes no AI calls).
//   node scripts/ai-readings.ts
// Reads the model's cached answers in validation/ai-cache (local only, from the paid run on 2026-12-01),
// re-runs the verifier on each against the sheet's own words, and writes only what passed.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pagePrompt, pageWordList, schedulePages, verifyReading } from '../src/core/aiTables.ts';
import { lastPage, type Word } from '../src/core/pdfTables.ts';
import { EXTRACT_MODEL, EXTRACT_SYSTEM } from '../src/llm/extract.ts';

const V = new URL('../validation/', import.meta.url);
const words = JSON.parse(readFileSync(new URL('yavapai-fair-street/words.json', V), 'utf8')) as Word[];
const SHEETS: Record<number, string> = { 4: 'M2.00', 34: 'E6.00', 35: 'E7.00' };

const pages = [];
for (const p of schedulePages(words, lastPage(words))) {
  const pw = pageWordList(words, p);
  const key = createHash('sha256').update(`${EXTRACT_MODEL}\u0000${EXTRACT_SYSTEM}\u0000${pagePrompt(pw)}`).digest('hex').slice(0, 16);
  const { reading, usage } = JSON.parse(readFileSync(new URL(`ai-cache/${key}.json`, V), 'utf8'));
  const sheet = SHEETS[p];
  if (!sheet) continue; // E0.00 and E0.01: the model returned nothing
  const v = verifyReading(reading, pw, p, sheet);
  pages.push({ page: p, sheet, usage, rows: v.mechanical, circuits: v.panels, rejected: v.rejected.length, unverified: v.unverified.length, incomplete: v.incomplete.length });
}

const out = {
  set: 'Yavapai County HVAC Upgrades, Fair Street',
  model: EXTRACT_MODEL,
  run: '2026-12-01',
  verifiedWith: execSync('git rev-parse --short HEAD').toString().trim(),
  note: 'Model answers are word IDs; every value here was rebuilt from the sheet words and passed the verifier. E6.00 rows use the equipment-row layout: tag, description, location, volts, phase, MCA, MOCP, rating, disconnect, sheet, remarks.',
  pages,
};
writeFileSync(new URL('../results/ai-readings-yavapai-2026-12-01.json', import.meta.url), JSON.stringify(out) + '\n');
console.log(pages.map((p) => `${p.sheet}: ${p.rows.length} rows, ${p.circuits.length} circuits, rejected ${p.rejected}, incomplete ${p.incomplete}`).join('\n'));
