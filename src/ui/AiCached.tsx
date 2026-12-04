import { useEffect, useState } from 'react';
import type { BidSet } from '../core/analyze.ts';
import { CONN_HEADER, MECH_HEADER, PANEL_HEADER } from '../core/pdfTables.ts';
import { canonicalTag, parseMechanicalSchedule, parsePanelSchedules } from '../core/schedules.ts';

interface Cached {
  model: string;
  run: string;
  verifiedWith: string;
  pages: { page: number; sheet: string; rows: string[][]; circuits: string[][]; rejected: number; incomplete: number }[];
}

const REPO = 'https://github.com/pharzy1/crosscheck';
const FILE = 'results/ai-readings-yavapai-2026-12-01.json';
const num = (s: string | undefined) => {
  const m = /\d+(?:\.\d+)?/.exec(s ?? '');
  return m ? Number(m[0]) : null;
};
const firstNo = (c: string) => Math.min(...c.split(/[-,\s]+/).filter(Boolean).map(Number));

/**
 * The AI reader's readings of the Yavapai schedules, cached from the paid run and verified against the
 * sheet words when cached. This page makes no AI calls; it compares them with the layout reader's reading
 * of the same sheets, here in the browser.
 */
export function AiCached({ set }: { set: BidSet }) {
  const [data, setData] = useState<Cached | null>(null);
  useEffect(() => {
    void import('../../results/ai-readings-yavapai-2026-12-01.json').then((m) => setData(m.default as Cached));
  }, []);
  if (!data) return null;
  const date = new Date(`${data.run}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const sheet = (s: string) => data.pages.find((p) => p.sheet === s);

  // M2.00 units: volts, phase, MCA and MOCP.
  const m = sheet('M2.00');
  const layoutEq = new Map(parseMechanicalSchedule(set.mechanical).map((e) => [canonicalTag(e.tag), e]));
  const aiEq = m ? parseMechanicalSchedule([MECH_HEADER, ...m.rows]) : [];
  const eqAgree = aiEq.filter((e) => {
    const l = layoutEq.get(canonicalTag(e.tag));
    return l && l.voltsText === e.voltsText && l.phase === e.phase && l.mca === e.mca && l.mocp === e.mocp;
  }).length;

  // E7.00 circuits: breaker, poles and the full circuit number.
  const p = sheet('E7.00');
  const layoutCk = new Map(parsePanelSchedules(set.panels).map((c) => [`${c.panel}|${firstNo(c.circuit)}`, c]));
  const aiCk = p ? parsePanelSchedules([PANEL_HEADER, ...p.circuits]) : [];
  const ckAgree = aiCk.filter((c) => {
    const l = layoutCk.get(`${c.panel}|${firstNo(c.circuit)}`);
    return l && l.breaker === c.breaker && l.poles === c.poles && l.circuit === c.circuit;
  }).length;

  // E6.00 connection rows: voltage, phases, MCA, MOCP and disconnect.
  const c = sheet('E6.00');
  const at = (h: string) => CONN_HEADER.indexOf(h);
  const layoutConn = new Map((set.connections ?? []).slice(1).map((r) => [canonicalTag(r[at('Tag')]!), r]));
  const connAgree = (c?.rows ?? []).filter((r) => {
    const l = layoutConn.get(canonicalTag(r[0]!));
    return l && num(l[at('Voltage')]) === num(r[3]) && num(l[at('Phases')]) === num(r[4]) && num(l[at('MCA')]) === num(r[5]) && num(l[at('MOCP')]) === num(r[6]) && l[at('Disc/Fuse/Poles')] === r[8];
  }).length;

  return (
    <div className="ai-cached">
      <p>
        <strong>
          Read by AI, verified, cached from the run on {date}
        </strong>{' '}
        ({data.model}). This page makes no AI calls. The model returned word positions; every value was rebuilt from the sheet's own words and checked
        before it was cached. Compared here with the layout reader's reading of the same sheets:
      </p>
      <ul>
        {m && (
          <li>
            M2.00: {aiEq.length} units read by AI; {eqAgree} agree with the layout reader on volts, phase, MCA and MOCP.
          </li>
        )}
        {p && (
          <li>
            E7.00: {aiCk.length} circuits read by AI (SPARE rows are skipped by design); {ckAgree} agree with the layout reader on breaker, poles and circuit number.
          </li>
        )}
        {c && (
          <li>
            E6.00: {c.rows.length} rows read by AI; {connAgree} agree with the layout reader on voltage, phases, MCA, MOCP and disconnect.
          </li>
        )}
      </ul>
      <p>
        Blind first run got 46/69 full circuit numbers on E7.00; the remaining 23 were rebuilt from the sheet's words in code (post-hoc).{' '}
        <a href={`${REPO}/blob/main/results/eval-ai-yavapai-2026-12-01.md`} target="_blank" rel="noreferrer">
          Results file
        </a>
        .
      </p>
      <p className="hint">
        Scored against hand transcriptions in{' '}
        <a href={`${REPO}/blob/main/results/eval-ai-yavapai-2026-12-01.md`} target="_blank" rel="noreferrer">
          the results file
        </a>
        , including what the first run got wrong. Cached readings:{' '}
        <a href={`${REPO}/blob/main/${FILE}`} target="_blank" rel="noreferrer">
          {FILE}
        </a>
        .
      </p>
    </div>
  );
}
