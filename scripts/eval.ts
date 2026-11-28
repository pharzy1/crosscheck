// Score Crosscheck against the hand-labelled sample bid set: `npm run eval`.
import { readFileSync } from 'node:fs';
import { analyze } from '../src/core/analyze.ts';
import { parseCsv } from '../src/core/csv.ts';
import { evaluate, type Truth } from '../src/core/evaluate.ts';
import { generateProject } from '../src/core/synthetic.ts';
import { extractSchedules, specTextFrom, type Word } from '../src/core/pdfTables.ts';

const sample = (f: string) => readFileSync(new URL(`../public/samples/${f}`, import.meta.url), 'utf8');
const a = analyze({
  mechanical: parseCsv(sample('mechanical-schedule.csv')),
  panels: parseCsv(sample('panel-schedules.csv')),
  specs: sample('specs.txt'),
});
const truth = JSON.parse(sample('truth.json')) as Truth;
const r = evaluate(a.coordination.findings, a.cells, a.unclear, truth);

console.log(`Schedule findings     ${r.findingsCaught}/${r.findingsExpected} caught, ${r.falseFindings} false alarms`);
console.log(`Responsibility matrix ${r.responsibilityCorrect}/${r.responsibilityExpected} cells correct`);
console.log(`Unclear sentences     ${r.unclearCaught}/${r.unclearExpected} caught, ${r.falseUnclear} false alarms`);
console.log(`RFIs drafted          ${a.rfis.length}`);
for (const m of r.mistakes) console.log(`  - ${m}`);
let failed = r.mistakes.length > 0;

// The same bid set read from the drawing and spec PDFs (word positions exported from public/samples/*.pdf).
const words = (f: string) => JSON.parse(readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8')) as Word[];
const x = extractSchedules(words('sample-drawings.words.json'));
const fromPdf = analyze({ mechanical: x.mechanical, panels: x.panels, specs: specTextFrom(words('sample-specs.words.json')) });
const p = evaluate(fromPdf.coordination.findings, fromPdf.cells, fromPdf.unclear, truth);
console.log(`\nRead from PDF: ${x.tables.length} schedules, ${x.mechanical.length - 1} units, ${x.panels.length - 1} circuits`);
console.log(`  findings ${p.findingsCaught}/${p.findingsExpected}, ${p.falseFindings} false alarms; responsibility ${p.responsibilityCorrect}/${p.responsibilityExpected}; unclear ${p.unclearCaught}/${p.unclearExpected}`);
for (const m of p.mistakes) console.log(`    - ${m}`);
failed ||= p.mistakes.length > 0;

console.log('\nAt scale: generated 13-story towers, mixed formatting, 4 planted errors of each kind');
for (const seed of [1, 7, 42, 99, 2026]) {
  const g = generateProject(seed, 12, 4);
  const t0 = performance.now();
  const s = analyze({ ...g.set, specs: '' });
  const ms = performance.now() - t0;
  const e = evaluate(s.coordination.findings, [], [], { findings: g.truth, responsibility: [], unclear: [] });
  console.log(`  seed ${String(seed).padEnd(5)} ${g.units} units, ${g.panels} panels: ${e.findingsCaught}/${e.findingsExpected} caught, ${e.falseFindings} false alarms, ${ms.toFixed(1)} ms`);
  for (const m of e.mistakes) console.log(`    - ${m}`);
  failed ||= e.mistakes.length > 0;
}
process.exitCode = failed ? 1 : 0;
