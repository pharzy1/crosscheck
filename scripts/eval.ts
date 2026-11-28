// Score Crosscheck on real public bid documents: `npm run eval`.
// Yavapai County HVAC Upgrades (Fair Street): the layout reader on sheets M2.00 and E7.00 against a
// hand transcription checked on the sheets. For the AI reader and the other real sets, see eval-ai.ts.
import { readFileSync } from 'node:fs';
import { analyze } from '../src/core/analyze.ts';
import { parseCsv } from '../src/core/csv.ts';
import { extractSchedules, type Word } from '../src/core/pdfTables.ts';
import { canonicalTag, parseMechanicalSchedule, parsePanelSchedules } from '../src/core/schedules.ts';

const fixture = (f: string) => readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8');
const words = JSON.parse(fixture('yavapai-schedules.words.json')) as Word[];
const labels = { mechanical: parseCsv(fixture('yavapai-mechanical-labels.csv')), panels: parseCsv(fixture('yavapai-panel-labels.csv')) };

const t0 = performance.now();
const x = extractSchedules(words, 39);
const ms = performance.now() - t0;
const truthEq = parseMechanicalSchedule(labels.mechanical);
const gotEq = new Map(parseMechanicalSchedule(x.mechanical).map((e) => [canonicalTag(e.tag), e]));
const eqOk = truthEq.filter((t) => {
  const g = gotEq.get(canonicalTag(t.tag));
  return g && g.voltsText === t.voltsText && g.phase === t.phase && g.mca === t.mca && g.mocp === t.mocp;
}).length;
const truthCk = parsePanelSchedules(labels.panels).filter((c) => c.tags.length);
const gotCk = parsePanelSchedules(x.panels);
const ckOk = truthCk.filter((t) => gotCk.some((g) => g.panel === t.panel && g.tags.join() === t.tags.join() && g.breaker === t.breaker && g.poles === t.poles)).length;
const fk = (f: { tag: string; code: string }) => `${canonicalTag(f.tag)} ${f.code}`;
const fromPdf = analyze({ ...x, specs: '' }).coordination.findings;
const fromLabels = new Set(analyze({ ...labels, specs: '' }).coordination.findings.map(fk));

console.log('Yavapai County HVAC Upgrades, Fair Street (public bid set, 39 sheets)');
console.log(`  read ${x.tables.length} schedules in ${ms.toFixed(0)} ms`);
console.log(`  units     ${eqOk}/${truthEq.length} match the hand transcription (volts, phase, MCA, MOCP)`);
console.log(`  circuits  ${ckOk}/${truthCk.length} equipment circuits match (breaker, poles)`);
console.log(`  findings  ${fromPdf.filter((f) => fromLabels.has(fk(f))).length}/${fromLabels.size} match the findings from the transcription`);
for (const f of fromPdf) console.log(`    ${f.severity === 'must-fix' ? 'conflict' : f.severity === 'check' ? 'verify  ' : 'note    '} ${f.title}`);
process.exitCode = eqOk === truthEq.length && ckOk === truthCk.length && fromPdf.length === fromLabels.size ? 0 : 1;
