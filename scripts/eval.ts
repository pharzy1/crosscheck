// Score Crosscheck on real public bid documents: `npm run eval`.
// Yavapai County HVAC Upgrades (Fair Street): the layout reader on sheets M2.00 and E7.00 against a
// hand transcription checked on the sheets. For the AI reader and the other real sets, see eval-ai.ts.
import { readFileSync } from 'node:fs';
import { analyze } from '../src/core/analyze.ts';
import { parseCsv } from '../src/core/csv.ts';
import { findSheetText } from '../src/core/drawingNotes.ts';
import { CONN_HEADER, extractConnections, extractSchedules, type Word } from '../src/core/pdfTables.ts';
import { crossCheck } from '../src/core/threeDocs.ts';
import { readSheets } from '../src/core/readSheets.ts';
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

// New in this round, reported apart so the numbers above stay comparable: sheet E6.00's connection schedule and the three-schedule cross-check.
const e6 = (JSON.parse(fixture('yavapai-notes.words.json')) as Word[]).filter((w) => w.page === 34);
const connLabels = parseCsv(fixture('yavapai-connection-labels.csv'));
const conn = extractConnections(e6, 39);
const cols = connLabels[0]!.map((h) => CONN_HEADER.indexOf(h));
const connOk = connLabels.slice(1).filter((l) => conn.rows.some((r) => cols.every((i, k) => r[i] === l[k]))).length;
const notes = {
  disconnects: findSheetText(e6, [34], /\d\)\s*DISCONNECTS\s+ARE\s+SHOWN\s+AS\s+FRAME\s+RATING\s*\/\s*FUSE\s+SIZE\./),
  conductors: findSheetText(e6, [34], /[A-Z]\.\s*CONDUCTOR\s+SIZES\s+BASED\s+ON[^]*$/),
};
const cross = crossCheck({ mechanical: x.mechanical, panels: x.panels, connections: conn.rows, provenance: { ...x.provenance, ...conn.provenance }, notes });
console.log('');
console.log('  New: E6.00 Mechanical Equipment Connection Schedule (layout reader)');
console.log(`  rows      ${connOk}/${connLabels.length - 1} match the hand transcription exactly (every column but KW, which is blacked out on the sheet)`);
console.log(`  new findings, M2.00 vs E6.00 vs E7.00 (${cross.filter((f) => f.severity !== 'info').length} to verify, ${cross.filter((f) => f.severity === 'info').length} note)`);
for (const f of cross) console.log(`    ${f.severity === 'must-fix' ? 'conflict' : f.severity === 'check' ? 'verify  ' : 'note    '} ${f.title}`);

// With the connection schedule and the notes that explain it, as the app reads the set: the findings list, and the RFIs (one per issue, ranked).
const full = analyze(readSheets(JSON.parse(fixture('yavapai-notes.words.json')) as Word[], 39).set);
console.log('');
console.log(`  With E6.00 and its notes (as the app reads the set): ${full.coordination.findings.length} findings`);
for (const f of full.coordination.findings) console.log(`    ${f.severity === 'must-fix' ? 'conflict' : f.severity === 'check' ? 'verify  ' : 'note    '} ${f.title}`);
console.log(`  RFIs: ${full.rfis.length} (one per issue, ranked)`);
for (const r of full.rfis) console.log(`    ${r.number} [tier ${r.tier}] ${r.subject}`);
process.exitCode = eqOk === truthEq.length && ckOk === truthCk.length && fromPdf.length === fromLabels.size && connOk === connLabels.length - 1 ? 0 : 1;
