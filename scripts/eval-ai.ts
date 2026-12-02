// Run the AI schedule reader on real bid sets and score it against hand labels.
//   node --env-file-if-exists=.env.local scripts/eval-ai.ts [set ...]
// Each set lives in validation/<name>/: words.json (word positions from the PDF) and,
// when hand-labelled, mechanical-schedule.csv, panel-schedules.csv and connection-schedule.csv.
// Model responses are cached in validation/ai-cache, so re-running costs nothing.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { combineReadings, pagePrompt, pageWordList, schedulePages, verifyReading, type PageReading } from '../src/core/aiTables.ts';
import { analyze } from '../src/core/analyze.ts';
import { parseCsv } from '../src/core/csv.ts';
import { CONN_HEADER, extractConnections, extractSchedules, lastPage, type Word } from '../src/core/pdfTables.ts';
import { crossCheck } from '../src/core/threeDocs.ts';
import { EXTRACT_MODEL, EXTRACT_SYSTEM } from '../src/llm/extract.ts';
import { canonicalTag, parseMechanicalSchedule, parsePanelSchedules } from '../src/core/schedules.ts';

const ROOT = new URL('../validation/', import.meta.url);
const CACHE = new URL('ai-cache/', ROOT);
mkdirSync(CACHE, { recursive: true });

// Claude Opus 5.5 list prices, USD per million tokens.
const PRICE = { input: 4, output: 20 };

const sets = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(ROOT).filter((d) => existsSync(new URL(`${d}/words.json`, ROOT)));

export const cacheKey = (page: string) => createHash('sha256').update(`${EXTRACT_MODEL}\u0000${EXTRACT_SYSTEM}\u0000${page}`).digest('hex').slice(0, 16);

async function read(page: string): Promise<{ reading: PageReading; usage: { input: number; output: number }; cached: boolean }> {
  // Keyed on the model and system prompt too, so changing either never reuses an old answer.
  const file = new URL(`${cacheKey(page)}.json`, CACHE);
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
const tokensAll = { input: 0, output: 0 };
const num = (s: string | undefined) => {
  const m = /\d+(?:\.\d+)?/.exec(s ?? '');
  return m ? Number(m[0]) : null;
};

for (const name of sets) {
  const words = JSON.parse(readFileSync(new URL(`${name}/words.json`, ROOT), 'utf8')) as Word[];
  const pageCount = lastPage(words);
  const pages = schedulePages(words, pageCount);
  // Pages where the layout reader finds an electrical connection schedule are scored against the connection labels.
  const connPages = new Set(extractConnections(words, pageCount).tables.map((t) => t.page));
  const verified: (ReturnType<typeof verifyReading> & { page: number; sheet: string })[] = [];
  const perPage: string[] = [];
  let tokens = { input: 0, output: 0 };
  for (const p of pages) {
    const pw = pageWordList(words, p);
    let got;
    try {
      got = await read(pagePrompt(pw));
    } catch (e) {
      console.error(`\nStopped: ${(e as Error).message}`);
      console.error('Nothing was scored. Add ANTHROPIC_API_KEY to .env.local in the crosscheck folder and run again.');
      process.exit(2);
    }
    const { reading, usage, cached } = got;
    if (!cached) tokens = { input: tokens.input + usage.input, output: tokens.output + usage.output };
    const sheet = sheetOf(words, p);
    const v = verifyReading(reading, pw, p, sheet);
    verified.push({ page: p, sheet, ...v });
    perPage.push(`  p.${p} ${sheet}: model returned ${reading.equipment.length} equipment rows, ${reading.circuits.length} circuits; kept ${v.mechanical.length} + ${v.panels.length}; rejected ${v.rejected.length}; column unverified ${v.unverified.length}; usage ${usage.input} in / ${usage.output} out${cached ? ' (cached, not billed this run)' : ''}`);
  }
  const cost = (tokens.input * PRICE.input + tokens.output * PRICE.output) / 1e6;
  spent += cost;
  tokensAll.input += tokens.input;
  tokensAll.output += tokens.output;
  const mechPages = verified.filter((v) => !connPages.has(v.page));
  const ai = combineReadings(mechPages, pageCount);
  const aiConn = verified.filter((v) => connPages.has(v.page)).flatMap((v) => v.mechanical);
  const layout = extractSchedules(words, pageCount);

  console.log(`\n=== ${name}: ${pageCount} sheets, ${pages.length} sent to the model (${pages.join(', ')})`);
  console.log(`Usage this run: ${tokens.input} input + ${tokens.output} output tokens = $${cost.toFixed(2)} at $${PRICE.input}/$${PRICE.output} per million (cached pages free)`);
  for (const l of perPage) console.log(l);
  console.log(`Layout reader for comparison: ${layout.mechanical.length - 1} units, ${layout.panels.length - 1} circuits`);
  const rejected = verified.flatMap((v) => v.rejected);
  const reasons = new Map<string, number>();
  for (const r of rejected) reasons.set(r.reason.replace(/".*?"/g, '"…"'), (reasons.get(r.reason.replace(/".*?"/g, '"…"')) ?? 0) + 1);
  console.log(`Rejected cells: ${rejected.length}`);
  for (const [r, n] of [...reasons].sort((a, b) => b[1] - a[1])) console.log(`  ${n} × ${r}`);
  for (const r of rejected.slice(0, 15)) console.log(`    p.${r.page} ${r.kind}: ${r.reason} [${r.text}]`);
  const incomplete = verified.flatMap((v) => v.incomplete);
  console.log(`Circuit incomplete (kept as cited, rest of the circuit numbers not found below): ${incomplete.length}`);
  for (const u of incomplete) console.log(`    p.${u.page} ${u.text}`);
  const unverified = verified.flatMap((v) => v.unverified);
  if (unverified.length) console.log(`Column unverified (used, no header found): ${[...new Set(unverified.map((u) => `p.${u.page} ${u.field}`))].join(', ')}`);

  const labelM = new URL(`${name}/mechanical-schedule.csv`, ROOT);
  const labelP = new URL(`${name}/panel-schedules.csv`, ROOT);
  const labelC = new URL(`${name}/connection-schedule.csv`, ROOT);
  if (!(existsSync(labelM) && existsSync(labelP))) {
    const f = analyze({ mechanical: ai.mechanical, panels: ai.panels, specs: '' }).coordination.findings;
    console.log(`No hand labels yet. Findings from the AI reading:`);
    for (const x of f) console.log(`  ${x.severity.padEnd(8)} ${x.title}`);
    continue;
  }
  const misses: string[] = [];

  // Mechanical equipment schedule.
  const truthEq = parseMechanicalSchedule(parseCsv(readFileSync(labelM, 'utf8')));
  const gotEq = parseMechanicalSchedule(ai.mechanical);
  const byTag = new Map(gotEq.map((e) => [canonicalTag(e.tag), e]));
  const field = { volts: 0, phase: 0, mca: 0, mocp: 0 };
  let found = 0;
  let allOk = 0;
  for (const t of truthEq) {
    const g = byTag.get(canonicalTag(t.tag));
    if (!g) {
      misses.push(`M: missed ${t.tag}`);
      continue;
    }
    found++;
    const ok = { volts: g.voltsText.includes(t.voltsText.split('/')[0]!), phase: g.phase === t.phase, mca: g.mca === t.mca, mocp: g.mocp === t.mocp };
    for (const k of Object.keys(field) as (keyof typeof field)[]) if (ok[k]) field[k]++;
    if (Object.values(ok).every(Boolean)) allOk++;
    else misses.push(`M: ${t.tag} got ${g.voltsText}/${g.phase} MCA ${g.mca} MOCP ${g.mocp}, expected ${t.voltsText}/${t.phase} MCA ${t.mca} MOCP ${t.mocp}`);
  }
  const extraEq = gotEq.filter((g) => !truthEq.some((t) => canonicalTag(t.tag) === canonicalTag(g.tag)));
  console.log(`Mechanical equipment schedule (${[...new Set(mechPages.filter((v) => v.mechanical.length).map((v) => v.sheet))].join(', ')}):`);
  console.log(`  units ${found}/${truthEq.length} found, ${allOk}/${found} all fields correct; volts ${field.volts}, phase ${field.phase}, MCA ${field.mca}, MOCP ${field.mocp} of ${found}; ${extraEq.length} extra${extraEq.length ? ` (${extraEq.map((e) => e.tag).join(', ')})` : ''}`);

  // Panel schedules.
  const truthCk = parsePanelSchedules(parseCsv(readFileSync(labelP, 'utf8')));
  const gotCk = parsePanelSchedules(ai.panels);
  // Matched by panel and lowest circuit number: descriptions repeat within a panel (SHUNT TRIP RELAY, WATER HEATER),
  // and a multi-pole circuit read as "1" instead of "1-3-5" still pairs with its row, then loses the circuit-number point.
  const firstNo = (c: string) => Math.min(...c.split(/[-,\s]+/).filter(Boolean).map(Number));
  const key = (c: { panel: string; circuit: string }) => `${c.panel}|${firstNo(c.circuit)}`;
  const desc = (s: string) => s.replace(/\s+/g, '').toUpperCase();
  const gotByKey = new Map(gotCk.map((c) => [key(c), c]));
  let ckFound = 0;
  const ckField = { description: 0, breaker: 0, poles: 0, circuit: 0 };
  const isSpare = (c: { description: string }) => /^(SPARE|SPACE)$/i.test(c.description.trim());
  for (const t of truthCk) {
    const g = gotByKey.get(key(t));
    if (!g) {
      misses.push(`P: missed ${t.panel} ${t.circuit} ${t.description}${isSpare(t) ? ' (the prompt says to skip SPARE and SPACE rows)' : ''}`);
      continue;
    }
    ckFound++;
    const ok = { description: desc(g.description) === desc(t.description), breaker: g.breaker === t.breaker, poles: g.poles === t.poles, circuit: g.circuit.replace(/,/g, '-') === t.circuit };
    for (const k of Object.keys(ckField) as (keyof typeof ckField)[]) if (ok[k]) ckField[k]++;
    if (!ok.description || !ok.breaker || !ok.poles) misses.push(`P: ${t.panel} ${t.circuit} got "${g.description}" ${g.breaker} A/${g.poles}P, expected "${t.description}" ${t.breaker} A/${t.poles}P`);
    if (!ok.circuit) misses.push(`P: ${t.panel} circuit number got ${g.circuit}, expected ${t.circuit}`);
  }
  const extraCk = gotCk.filter((g) => !truthCk.some((t) => key(t) === key(g)));
  const spares = truthCk.filter(isSpare).length;
  console.log(`Panel schedules (matched by panel and first circuit number):`);
  console.log(`  circuits ${ckFound}/${truthCk.length} found (${ckFound}/${truthCk.length - spares} not counting ${spares} SPARE/SPACE rows, which the prompt says to skip); description ${ckField.description}, breaker ${ckField.breaker}, poles ${ckField.poles}, full circuit number ${ckField.circuit} of ${ckFound}; ${extraCk.length} extra`);

  // Electrical connection schedule: the reader returns these as equipment rows; scored on the columns its schema has.
  let connTruth: string[][] = [];
  if (existsSync(labelC)) {
    connTruth = parseCsv(readFileSync(labelC, 'utf8'));
    const H = connTruth[0]!;
    const col = (r: string[], h: string) => r[H.indexOf(h)] ?? '';
    const gotC = new Map(aiConn.map((r) => [canonicalTag(r[0]!), r]));
    const cf = { Description: 0, Location: 0, Voltage: 0, Phases: 0, MCA: 0, MOCP: 0, 'Disc/Fuse/Poles': 0 };
    let cFound = 0;
    for (const t of connTruth.slice(1)) {
      const g = gotC.get(canonicalTag(t[0]!));
      if (!g) {
        misses.push(`C: missed ${t[0]}`);
        continue;
      }
      cFound++;
      const ok: Record<keyof typeof cf, boolean> = {
        Description: g[1] === col(t, 'Description'),
        Location: g[2] === col(t, 'Location'),
        Voltage: num(g[3]) === num(col(t, 'Voltage')),
        Phases: num(g[4]) === num(col(t, 'Phases')),
        MCA: num(g[5]) === num(col(t, 'MCA')),
        MOCP: num(g[6]) === num(col(t, 'MOCP')),
        'Disc/Fuse/Poles': g[8] === col(t, 'Disc/Fuse/Poles'),
      };
      for (const k of Object.keys(cf) as (keyof typeof cf)[]) if (ok[k]) cf[k]++;
      const bad = (Object.keys(ok) as (keyof typeof cf)[]).filter((k) => !ok[k]);
      if (bad.length) misses.push(`C: ${t[0]} wrong ${bad.join(', ')} (got ${g.slice(1, 9).join(' | ')})`);
    }
    const extraC = aiConn.filter((r) => !connTruth.slice(1).some((t) => canonicalTag(t[0]!) === canonicalTag(r[0]!)));
    console.log(`Electrical connection schedule (${[...connPages].map((p) => sheetOf(words, p)).join(', ')}):`);
    console.log(`  rows ${cFound}/${connTruth.length - 1} found; ${Object.entries(cf).map(([k, n]) => `${k} ${n}`).join(', ')} of ${cFound}; ${extraC.length} extra`);
    console.log(`  not scored (no field in the reader's schema): VA, HP, kVA, Conduit, Wire, Circuit, Notes`);
  }

  // Findings.
  const fk = (f: { tag: string; code: string }) => `${canonicalTag(f.tag)} ${f.code}`;
  const tf = new Set(analyze({ mechanical: parseCsv(readFileSync(labelM, 'utf8')), panels: parseCsv(readFileSync(labelP, 'utf8')), specs: '' }).coordination.findings.map(fk));
  const af = new Set(analyze({ mechanical: ai.mechanical, panels: ai.panels, specs: '' }).coordination.findings.map(fk));
  console.log(`Findings (equipment vs panel schedules): ${[...tf].filter((x) => af.has(x)).length}/${tf.size} reproduced, ${[...af].filter((x) => !tf.has(x)).length} not in the labelled answer`);
  if (connTruth.length) {
    const H = connTruth[0]!;
    // The reader's schema has no E6.00 circuit field, so the like-for-like answer blanks the labels' Circuit column too.
    const asConn = (rows: string[][], keep: (h: string) => boolean) => [CONN_HEADER, ...rows.map((r) => CONN_HEADER.map((h) => (H.includes(h) && keep(h) ? r[H.indexOf(h)]! : '')))];
    const aiAsConn = [CONN_HEADER, ...aiConn.map((r) => CONN_HEADER.map((h) => ({ Tag: r[0], Description: r[1], Location: r[2], MCA: r[5], MOCP: r[6], Voltage: r[3], Phases: r[4], 'Disc/Fuse/Poles': r[8], Sheet: r[9] } as Record<string, string | undefined>)[h] ?? ''))];
    const labelX = (keep: (h: string) => boolean) => crossCheck({ mechanical: parseCsv(readFileSync(labelM, 'utf8')), panels: parseCsv(readFileSync(labelP, 'utf8')), connections: asConn(connTruth.slice(1), keep) }).filter((f) => f.severity !== 'info');
    const aiX = crossCheck({ mechanical: ai.mechanical, panels: ai.panels, connections: aiAsConn }).filter((f) => f.severity !== 'info');
    const xk = (f: { code: string; tags: string[] }) => `${f.code} ${f.tags.map(canonicalTag).sort().join(',')}`;
    const tx = new Set(labelX((h) => h !== 'Circuit').map(xk));
    const full = new Set(labelX(() => true).map(xk));
    const ax = new Set(aiX.map(xk));
    console.log(`Findings (three schedules, E6.00 circuit numbers left out on both sides): ${[...tx].filter((x) => ax.has(x)).length}/${tx.size} reproduced, ${[...ax].filter((x) => !tx.has(x)).length} not in the labelled answer`);
    const needCkt = [...full].filter((x) => !tx.has(x));
    console.log(`  out of reach of this reader: ${needCkt.length} of the ${full.size} findings from the full labels need E6.00's Circuit column, which the reader's schema has no field for`);
    for (const x of [...tx].filter((x) => !ax.has(x))) misses.push(`X: finding not reproduced: ${x}`);
  }
  console.log(`Differences from the labels (${misses.length}):`);
  for (const m of misses) console.log(`  - ${m}`);
}
console.log(`\nTotal this run: ${tokensAll.input} input + ${tokensAll.output} output tokens, $${spent.toFixed(2)}`);
