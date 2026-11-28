// Run the AI schedule reader on real bid sets and score it against hand labels.
//   node --env-file-if-exists=.env.local scripts/eval-ai.ts [set ...]
// Each set lives in validation/<name>/: words.json (word positions from the PDF) and,
// when hand-labelled, mechanical-schedule.csv and panel-schedules.csv.
// Model responses are cached in validation/ai-cache, so re-running costs nothing.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { combineReadings, pagePrompt, pageWordList, schedulePages, verifyReading, type PageReading, type Rejected } from '../src/core/aiTables.ts';
import { analyze } from '../src/core/analyze.ts';
import { parseCsv } from '../src/core/csv.ts';
import { extractSchedules, lastPage, type Word } from '../src/core/pdfTables.ts';
import { canonicalTag, parseMechanicalSchedule, parsePanelSchedules } from '../src/core/schedules.ts';

const ROOT = new URL('../validation/', import.meta.url);
const CACHE = new URL('ai-cache/', ROOT);
mkdirSync(CACHE, { recursive: true });

// Claude Opus 5.5 list prices, USD per million tokens.
const PRICE = { input: 4, output: 20 };

const sets = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(ROOT).filter((d) => existsSync(new URL(`${d}/words.json`, ROOT)));

async function read(page: string): Promise<{ reading: PageReading; usage: { input: number; output: number }; cached: boolean }> {
  const file = new URL(`${createHash('sha256').update(page).digest('hex').slice(0, 16)}.json`, CACHE);
  if (existsSync(file)) return { ...JSON.parse(readFileSync(file, 'utf8')), cached: true };
  const { handleExtract } = await import('../server/extract.ts');
  const out = await handleExtract({ page });
  if (out.status !== 200) throw new Error(`extract failed: ${JSON.stringify(out.json)}`);
  writeFileSync(file, JSON.stringify(out.json));
  return { ...(out.json as { reading: PageReading; usage: { input: number; output: number } }), cached: false };
}

const sheetOf = (ws: Word[], page: number) => {
  const pw = ws.filter((w) => w.page === page);
  const W = Math.max(...pw.map((w) => w.x1));
  const H = Math.max(...pw.map((w) => w.bottom));
  const c = pw.filter((w) => /^[A-Z]{1,2}-?\d{1,3}(?:\.\d{1,2})?$/.test(w.text) && w.x0 > W * 0.7 && w.top > H * 0.75).sort((a, b) => b.x1 + b.bottom - (a.x1 + a.bottom));
  return c[0]?.text ?? `p. ${page}`;
};

let spent = 0;
for (const name of sets) {
  const words = JSON.parse(readFileSync(new URL(`${name}/words.json`, ROOT), 'utf8')) as Word[];
  const pageCount = lastPage(words);
  const pages = schedulePages(words, pageCount);
  const verified = [];
  const rejected: Rejected[] = [];
  let tokens = { input: 0, output: 0 };
  for (const p of pages) {
    const pw = pageWordList(words, p);
    const { reading, usage, cached } = await read(pagePrompt(pw));
    if (!cached) tokens = { input: tokens.input + usage.input, output: tokens.output + usage.output };
    const sheet = sheetOf(words, p);
    const v = verifyReading(reading, pw, p, sheet);
    verified.push({ page: p, sheet, ...v });
    rejected.push(...v.rejected);
  }
  const cost = (tokens.input * PRICE.input + tokens.output * PRICE.output) / 1e6;
  spent += cost;
  const ai = combineReadings(verified, pageCount);
  const layout = extractSchedules(words, pageCount);

  console.log(`\n=== ${name}: ${pageCount} sheets, ${pages.length} with schedules (${pages.join(', ')})`);
  console.log(`AI reader:     ${ai.mechanical.length - 1} units, ${ai.panels.length - 1} circuits, ${rejected.length} cells rejected; this run $${cost.toFixed(2)} (${tokens.input} in / ${tokens.output} out tokens, cached pages free)`);
  console.log(`Layout reader: ${layout.mechanical.length - 1} units, ${layout.panels.length - 1} circuits`);
  for (const r of rejected.slice(0, 8)) console.log(`  rejected p.${r.page} ${r.kind}: ${r.reason} [${r.text}]`);

  // Score against hand labels when the set has them.
  const labelM = new URL(`${name}/mechanical-schedule.csv`, ROOT);
  const labelP = new URL(`${name}/panel-schedules.csv`, ROOT);
  if (existsSync(labelM) && existsSync(labelP)) {
    const truthEq = parseMechanicalSchedule(parseCsv(readFileSync(labelM, 'utf8')));
    const gotEq = parseMechanicalSchedule(ai.mechanical);
    const byTag = new Map(gotEq.map((e) => [canonicalTag(e.tag), e]));
    let found = 0;
    let fieldsOk = 0;
    const misses: string[] = [];
    for (const t of truthEq) {
      const g = byTag.get(canonicalTag(t.tag));
      if (!g) {
        misses.push(`missed unit ${t.tag}`);
        continue;
      }
      found++;
      const same = g.voltsText.includes(t.voltsText.split('/')[0]!) && g.phase === t.phase && g.mca === t.mca && g.mocp === t.mocp;
      if (same) fieldsOk++;
      else misses.push(`${t.tag}: got ${g.voltsText}/${g.phase} MCA ${g.mca} MOCP ${g.mocp}, expected ${t.voltsText}/${t.phase} MCA ${t.mca} MOCP ${t.mocp}`);
    }
    const extraEq = gotEq.filter((g) => !truthEq.some((t) => canonicalTag(t.tag) === canonicalTag(g.tag)));
    const truthCk = parsePanelSchedules(parseCsv(readFileSync(labelP, 'utf8')));
    const gotCk = parsePanelSchedules(ai.panels);
    const key = (c: { panel: string; description: string }) => `${c.panel}|${c.description.replace(/\s+/g, '').toUpperCase()}`;
    const gotByKey = new Map(gotCk.map((c) => [key(c), c]));
    let ckFound = 0;
    let ckOk = 0;
    for (const t of truthCk) {
      const g = gotByKey.get(key(t));
      if (!g) {
        misses.push(`missed circuit ${t.panel} ${t.circuit} ${t.description}`);
        continue;
      }
      ckFound++;
      if (g.breaker === t.breaker && g.poles === t.poles) ckOk++;
      else misses.push(`${t.panel} ${t.description}: got ${g.breaker} A/${g.poles}P, expected ${t.breaker} A/${t.poles}P`);
    }
    const truthFindings = analyze({ mechanical: parseCsv(readFileSync(labelM, 'utf8')), panels: parseCsv(readFileSync(labelP, 'utf8')), specs: '' }).coordination.findings;
    const aiFindings = analyze({ mechanical: ai.mechanical, panels: ai.panels, specs: '' }).coordination.findings;
    const fk = (f: { tag: string; code: string }) => `${canonicalTag(f.tag)} ${f.code}`;
    const tf = new Set(truthFindings.map(fk));
    const af = new Set(aiFindings.map(fk));
    console.log(`Against hand labels:`);
    console.log(`  units     ${found}/${truthEq.length} found, ${fieldsOk}/${found} with volts, phase, MCA and MOCP all correct, ${extraEq.length} extra`);
    console.log(`  circuits  ${ckFound}/${truthCk.length} found, ${ckOk}/${ckFound} with breaker and poles correct`);
    console.log(`  findings  ${[...tf].filter((x) => af.has(x)).length}/${tf.size} reproduced, ${[...af].filter((x) => !tf.has(x)).length} not in the labelled answer`);
    for (const m of misses.slice(0, 12)) console.log(`    - ${m}`);
  } else {
    const f = analyze({ mechanical: ai.mechanical, panels: ai.panels, specs: '' }).coordination.findings;
    console.log(`No hand labels yet. Findings from the AI reading:`);
    for (const x of f) console.log(`  ${x.severity.padEnd(8)} ${x.title}`);
  }
}
console.log(`\nTotal spent this run: $${spent.toFixed(2)}`);
