// Render the sample bid set as drawing sheets and a spec book, as HTML for printing to PDF.
//   node scripts/make-sample-pdfs.ts <out-dir>
// then print each HTML file with headless Chrome:
//   chrome --headless --no-pdf-header-footer --print-to-pdf=public/samples/bid-set-drawings.pdf <out-dir>/drawings.html
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from '../src/core/csv.ts';

const out = process.argv[2] ?? 'dist-samples';
mkdirSync(out, { recursive: true });
const sample = (f: string) => readFileSync(new URL(`../public/samples/${f}`, import.meta.url), 'utf8');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const PROJECT = 'MEDICAL OFFICE BUILDING';
const style = `
@page { size: 17in 11in; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
.sheet { width: 17in; height: 11in; padding: 0.35in; position: relative; page-break-after: always; }
.frame { position: absolute; inset: 0.35in; border: 2px solid #000; }
.content { position: absolute; left: 0.6in; top: 0.6in; right: 3.4in; bottom: 0.6in; }
.tb { position: absolute; right: 0.35in; top: 0.35in; bottom: 0.35in; width: 2.8in; border-left: 2px solid #000; padding: 0.15in; font-size: 9pt; }
.tb .firm { font-weight: bold; font-size: 11pt; }
.tb .proj { margin-top: 0.4in; font-weight: bold; }
.tb .title { position: absolute; bottom: 1.3in; left: 0.15in; right: 0.15in; font-weight: bold; font-size: 11pt; }
.tb .num { position: absolute; bottom: 0.25in; right: 0.2in; font-size: 30pt; font-weight: bold; }
.tb .note { position: absolute; bottom: 2.2in; left: 0.15in; right: 0.15in; font-size: 7pt; }
h2 { font-size: 11pt; margin: 0 0 4pt; }
.meta { font-size: 8pt; margin: 0 0 4pt; }
table { border-collapse: collapse; font-size: 8pt; margin-bottom: 0.3in; }
th, td { border: 1px solid #000; padding: 2pt 6pt; text-align: center; white-space: nowrap; }
th { font-weight: bold; }
.pair { display: flex; gap: 0.5in; align-items: flex-start; }
.notes { font-size: 8pt; width: 6in; position: absolute; left: 0; bottom: 0; }
.spec { width: 8.5in; height: 11in; padding: 0.9in 1in; position: relative; page-break-after: always; font-size: 10pt; line-height: 1.45; }
.spec p { margin: 0 0 6pt; }
.spec .foot { position: absolute; bottom: 0.6in; left: 0; right: 0; text-align: center; }
`;

function sheet(num: string, title: string, body: string, note = 'ISSUED FOR BID. SAMPLE DOCUMENTS, SYNTHETIC DATA.') {
  return `<section class="sheet"><div class="frame"></div><div class="content">${body}</div>
<div class="tb"><div class="firm">SAMPLE ENGINEERS</div><div>MECHANICAL / ELECTRICAL</div><div class="proj">${PROJECT}</div><div>BID SET</div>
<div class="note">${note}</div><div class="title">${title}</div><div class="num">${num}</div></div></section>`;
}

// M-601: mechanical equipment schedule.
const mech = parseCsv(sample('mechanical-schedule.csv'));
const [mh, ...mrows] = mech;
const pick = ['Tag', 'Description', 'Area Served', 'Volts', 'Phase', 'MCA', 'MOCP', 'HP / kW', 'Disconnect', 'Remarks'];
const label: Record<string, string> = { Tag: 'TAG', Description: 'DESCRIPTION', 'Area Served': 'AREA SERVED', Volts: 'VOLTS', Phase: 'PH', MCA: 'MCA', MOCP: 'MOCP', 'HP / kW': 'HP/KW', Disconnect: 'DISC.', Remarks: 'REMARKS' };
const idx = pick.map((p) => mh!.indexOf(p));
const mechTable = `<h2>MECHANICAL EQUIPMENT SCHEDULE</h2><table><tr>${pick.map((p) => `<th>${label[p]}</th>`).join('')}</tr>
${mrows.map((r) => `<tr>${idx.map((i) => `<td>${esc((r[i] ?? '').toUpperCase())}</td>`).join('')}</tr>`).join('\n')}</table>`;
const notes = `<div class="notes"><b>GENERAL NOTES</b><p>1. ELECTRICAL CHARACTERISTICS ARE BASED ON THE BASIS OF DESIGN. VERIFY WITH APPROVED SUBMITTALS.</p><p>2. SEE SPECIFICATION SECTION 23 05 13 FOR MOTOR REQUIREMENTS.</p></div>`;

// E-601 to E-603: panel schedules, one table per panel.
const panels = parseCsv(sample('panel-schedules.csv'));
const [, ...prows] = panels;
const byPanel = new Map<string, string[][]>();
for (const r of prows) byPanel.set(r[0]!, [...(byPanel.get(r[0]!) ?? []), r]);
const panelTable = (name: string) => {
  const rows = byPanel.get(name)!;
  return `<div><h2>PANEL ${name}</h2><p class="meta">VOLTAGE: ${rows[0]![2]} &nbsp; MOUNTING: SURFACE</p><table>
<tr><th>CKT</th><th>DESCRIPTION</th><th>TRIP</th><th>POLES</th><th>WIRE</th><th>KVA</th></tr>
${rows.map((r) => `<tr><td>${r[3]}</td><td>${esc(r[4]!)}</td><td>${r[5]}A</td><td>${r[6]}</td><td>${esc(r[7]!)}</td><td>${r[8]}</td></tr>`).join('\n')}</table></div>`;
};
const sheets = [
  sheet('M-601', 'MECHANICAL SCHEDULES', mechTable + notes),
  sheet('E-601', 'DISTRIBUTION PANEL SCHEDULE', panelTable('MDP')),
  sheet('E-602', 'PANEL SCHEDULES - 480V', `<div class="pair">${panelTable('H1')}${panelTable('H2')}</div>`),
  sheet('E-603', 'PANEL SCHEDULES - 208V', `<div class="pair">${panelTable('L1')}${panelTable('L2')}</div>`),
];
writeFileSync(join(out, 'drawings.html'), `<!doctype html><html><head><meta charset="utf-8"><style>${style}</style></head><body>${sheets.join('\n')}</body></html>`);

// Spec book: one printed page per "--- page N ---" block, page number in the footer.
const pages = sample('specs.txt').split(/^--- page (\S+) ---$/m).slice(1);
const specPages: string[] = [];
for (let i = 0; i < pages.length; i += 2) {
  const n = pages[i]!;
  const body = pages[i + 1]!.trim().split(/\n+/).map((l) => `<p>${esc(l)}</p>`).join('');
  specPages.push(`<section class="spec">${body}<div class="foot">${n}</div></section>`);
}
writeFileSync(join(out, 'specs.html'), `<!doctype html><html><head><meta charset="utf-8"><style>${style}@page { size: 8.5in 11in; }</style></head><body>${specPages.join('\n')}</body></html>`);
console.log(`wrote ${out}/drawings.html and ${out}/specs.html`);
