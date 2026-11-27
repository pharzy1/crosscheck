// Score Crosscheck against the hand-labelled sample bid set: `npm run eval`.
import { readFileSync } from 'node:fs';
import { analyze } from '../src/core/analyze.ts';
import { parseCsv } from '../src/core/csv.ts';
import { evaluate, type Truth } from '../src/core/evaluate.ts';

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
process.exitCode = r.mistakes.length > 0 ? 1 : 0;
