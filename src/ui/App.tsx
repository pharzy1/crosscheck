import { useCallback, useEffect, useMemo, useState } from 'react';
import { analyze, type Analysis, type BidSet } from '../core/analyze.ts';
import { InputFormatError, parseCsv } from '../core/csv.ts';
import { diffAnalyses } from '../core/diff.ts';
import { evaluate } from '../core/evaluate.ts';
import { scopeLetter, type Carry, type Trade } from '../core/scope.ts';
import { generateProject } from '../core/synthetic.ts';
import type { FindingCode, ResponsibilityClaim, UnclearSentence } from '../core/types.ts';
import { readXlsxRows, XlsxError } from '../core/xlsx.ts';
import { buildRequest, type Reading } from '../llm/request.ts';
import { Changes } from './Changes.tsx';
import { CoordinationTable, RowDetail } from './Coordination.tsx';
import { Report } from './Report.tsx';
import { CellDetail, cellKey, ResponsibilityMatrix, unclearKey, UnclearList, type ReviewState } from './Responsibility.tsx';
import { RfiList } from './Rfis.tsx';
import { ScopeLetterView } from './ScopeLetter.tsx';

type Tab = 'coordination' | 'responsibility' | 'scope' | 'rfis';
type DatasetKey = 'bid' | 'addendum' | 'scale' | 'upload';

interface Loaded {
  key: DatasetKey;
  label: string;
  project: string;
  set: BidSet;
  /** The earlier issue this one is compared against. */
  previous: { label: string; set: BidSet } | null;
  /** For generated projects: what was planted, so accuracy can be shown. */
  planted: { tag: string; code: FindingCode }[] | null;
  /** How long a full check of this set took, measured when it was loaded. */
  ms: number | null;
}

const PROJECT = 'Medical office building (synthetic sample)';

async function sample(path: string): Promise<string> {
  const res = await fetch(`${import.meta.env.BASE_URL}samples/${path}`);
  if (!res.ok) throw new Error(`Couldn't load the sample file ${path}.`);
  return res.text();
}

async function sampleSet(dir: string): Promise<BidSet> {
  const [mech, panels, specs] = await Promise.all([sample(`${dir}mechanical-schedule.csv`), sample(`${dir}panel-schedules.csv`), sample(`${dir}specs.txt`)]);
  return { mechanical: parseCsv(mech), panels: parseCsv(panels), specs };
}

async function loadDataset(key: Exclude<DatasetKey, 'upload'>): Promise<Loaded> {
  const bid = await sampleSet('');
  if (key === 'bid') {
    return { key, label: 'Bid set: M-601 equipment schedule, E-601 to E-603 panel schedules, 7 spec sections (synthetic data)', project: PROJECT, set: bid, previous: null, planted: null, ms: null };
  }
  if (key === 'addendum') {
    return {
      key,
      label: 'Addendum 1: revised equipment and panel schedules, revised Sections 23 33 00 and 26 28 16, compared with the bid set (synthetic data)',
      project: `${PROJECT}, Addendum 1`,
      set: await sampleSet('addendum-1/'),
      previous: { label: 'the bid set', set: bid },
      planted: null,
      ms: null,
    };
  }
  const g = generateProject(7, 12, 4);
  const set = { ...g.set, specs: bid.specs };
  const t0 = performance.now();
  analyze(set);
  const ms = performance.now() - t0;
  return {
    key,
    label: `At scale: generated 13-story tower, ${g.units} scheduled units on ${g.panels} panels with ${g.truth.length} planted errors; the sample's spec sections`,
    project: 'Generated 13-story tower (synthetic)',
    set,
    previous: null,
    planted: g.truth,
    ms,
  };
}

async function readRows(file: File): Promise<string[][]> {
  return /\.xlsx$/i.test(file.name) ? readXlsxRows(await file.arrayBuffer()) : parseCsv(await file.text());
}

function message(e: unknown): string {
  if (e instanceof InputFormatError || e instanceof XlsxError || e instanceof Error) return e.message;
  return String(e);
}

const DATASETS: { key: Exclude<DatasetKey, 'upload'>; label: string }[] = [
  { key: 'bid', label: 'Bid set' },
  { key: 'addendum', label: 'Addendum 1' },
  { key: 'scale', label: 'At scale: 292 units' },
];

export function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('coordination');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedCell, setSelectedCell] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<ResponsibilityClaim[]>([]);
  const [reviews, setReviews] = useState<Record<string, ReviewState | undefined>>({});
  const [files, setFiles] = useState<{ mech: File | null; panels: File | null; specs: File | null }>({ mech: null, panels: null, specs: null });
  const [compareUpload, setCompareUpload] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [trade, setTrade] = useState<Trade>('26');
  const [choices, setChoices] = useState<Record<string, Carry>>({});
  const [reportOpen, setReportOpen] = useState(false);

  const show = useCallback((d: Loaded) => {
    setLoaded(d);
    setAccepted([]);
    setReviews({});
    setChoices({});
    setSelectedTag(null);
    setSelectedCell(null);
    setError(null);
  }, []);

  const open = useCallback(
    (key: Exclude<DatasetKey, 'upload'>) => {
      loadDataset(key).then(show, (e: unknown) => setError(message(e)));
    },
    [show],
  );

  useEffect(() => {
    loadDataset('bid').then(show, (e: unknown) => setError(message(e)));
  }, [show]);

  const result = useMemo<{ analysis: Analysis } | { error: string } | null>(() => {
    if (!loaded) return null;
    try {
      return { analysis: analyze(loaded.set, accepted) };
    } catch (e) {
      return { error: message(e) };
    }
  }, [loaded, accepted]);
  const a = result && 'analysis' in result ? result.analysis : null;

  const diff = useMemo(() => {
    if (!a || !loaded?.previous) return null;
    try {
      return diffAnalyses(analyze(loaded.previous.set), a);
    } catch {
      return null;
    }
  }, [a, loaded]);

  const accuracy = useMemo(() => {
    if (!a || !loaded?.planted) return null;
    return evaluate(a.coordination.findings, [], [], { findings: loaded.planted, responsibility: [], unclear: [] });
  }, [a, loaded]);

  const letter = useMemo(
    () => (a ? scopeLetter(trade, a.cells, a.unclear, a.coordination.findings, a.rfis, a.equipment, choices) : null),
    [a, trade, choices],
  );

  const rows = a?.coordination.rows ?? [];
  const tag = selectedTag ?? a?.coordination.findings[0]?.tag ?? rows[0]?.tag ?? null;
  const row = rows.find((r) => r.tag === tag) ?? null;
  const disputed = a?.cells.filter((c) => c.status === 'gap' || c.status === 'overlap' || c.status === 'conflict') ?? [];
  const cellId = selectedCell ?? (disputed[0] ? cellKey(disputed[0]) : a?.cells[0] ? cellKey(a.cells[0]) : null);
  const cell = a?.cells.find((c) => cellKey(c) === cellId) ?? null;

  const stats = useMemo(() => {
    if (!a) return null;
    const f = a.coordination.findings;
    return {
      equipment: a.coordination.equipmentCount,
      circuits: a.coordination.circuitCount,
      mustFix: f.filter((x) => x.severity === 'must-fix').length,
      check: f.filter((x) => x.severity === 'check').length,
      gaps: new Set(a.cells.filter((c) => c.status === 'gap').map((c) => c.item)).size,
      overlaps: new Set(a.cells.filter((c) => c.status === 'overlap' || c.status === 'conflict').map((c) => c.item)).size,
      rfis: a.rfis.length,
    };
  }, [a]);

  async function runUploads() {
    if (!files.mech || !files.panels) {
      setError('Choose the mechanical equipment schedule and the panel schedules. The spec text is optional.');
      return;
    }
    try {
      const [mechanical, panels, specs] = await Promise.all([readRows(files.mech), readRows(files.panels), files.specs ? files.specs.text() : Promise.resolve('')]);
      const next: Loaded = {
        key: 'upload',
        label: `${files.mech.name}, ${files.panels.name}${files.specs ? `, ${files.specs.name}` : ' (no spec text)'}${compareUpload && loaded ? `, compared with ${loaded.project}` : ''}`,
        project: files.mech.name.replace(/\.(csv|xlsx)$/i, ''),
        set: { mechanical, panels, specs },
        previous: compareUpload && loaded ? { label: loaded.project, set: loaded.set } : null,
        planted: null,
        ms: null,
      };
      analyze(next.set); // surface format errors before replacing the current set
      show(next);
      setUploadOpen(false);
    } catch (e) {
      setError(message(e));
    }
  }

  async function ask(u: UnclearSentence) {
    const key = unclearKey(u);
    setReviews((r) => ({ ...r, [key]: { state: 'loading' } }));
    try {
      const res = await fetch('/api/resolve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(buildRequest(u)) });
      const body = (await res.json().catch(() => ({}))) as Reading | { error?: string };
      if (!res.ok || !('status' in body)) {
        const msg = 'error' in body && body.error ? body.error : `The reviewer couldn't be reached (${res.status}).`;
        setReviews((r) => ({ ...r, [key]: { state: 'error', message: msg } }));
        return;
      }
      setReviews((r) => ({ ...r, [key]: { state: 'done', reading: body } }));
    } catch {
      setReviews((r) => ({ ...r, [key]: { state: 'error', message: "The reviewer couldn't be reached. This sentence stays an RFI." } }));
    }
  }

  function accept(u: UnclearSentence, reading: Extract<Reading, { status: 'read' }>) {
    setAccepted((xs) => [
      ...xs,
      ...reading.claims.map((c) => ({ item: u.item, role: c.role, party: c.party, sectionDivision: u.sectionDivision, qualifier: null, phrase: c.quote, source: u.source })),
    ]);
  }

  function dismiss(u: UnclearSentence) {
    setReviews((r) => ({ ...r, [unclearKey(u)]: undefined }));
  }

  const tabs: [Tab, string][] = a
    ? [
        ['coordination', `Schedules (${a.coordination.findings.length})`],
        ['responsibility', `Responsibility (${disputed.length + a.unclear.length})`],
        ['scope', 'Scope letter'],
        ['rfis', `RFIs (${a.rfis.length})`],
      ]
    : [];

  return (
    <div className="app">
      <header className="masthead">
        <div>
          <h1>Crosscheck</h1>
          <p className="tagline">Mechanical–electrical coordination for bid sets: does every unit have the right circuit, and does every trade know it's theirs?</p>
        </div>
        <div className="row">
          {a && (
            <button type="button" className="btn" onClick={() => setReportOpen(true)}>
              Coordination report
            </button>
          )}
          <button type="button" className="btn btn-primary" aria-expanded={uploadOpen} aria-controls="upload" onClick={() => setUploadOpen((o) => !o)}>
            Check your own documents
          </button>
        </div>
      </header>

      {uploadOpen && (
        <form
          id="upload"
          className="panel upload-panel"
          onSubmit={(e) => {
            e.preventDefault();
            void runUploads();
          }}
        >
          <label className="field">
            <span>Mechanical equipment schedule (CSV or Excel)</span>
            <input type="file" accept=".csv,.xlsx" onChange={(e) => setFiles((f) => ({ ...f, mech: e.target.files?.[0] ?? null }))} />
            <span className="hint">Columns: Tag, Volts, Phase, MCA, MOCP. Optional: Description, Disconnect, Sheet, Remarks.</span>
          </label>
          <label className="field">
            <span>Panel schedules (CSV or Excel)</span>
            <input type="file" accept=".csv,.xlsx" onChange={(e) => setFiles((f) => ({ ...f, panels: e.target.files?.[0] ?? null }))} />
            <span className="hint">One row per circuit: Panel, System, Circuit, Description, Breaker, Poles, Wire.</span>
          </label>
          <label className="field">
            <span>Specification text (optional, .txt)</span>
            <input type="file" accept=".txt,text/plain" onChange={(e) => setFiles((f) => ({ ...f, specs: e.target.files?.[0] ?? null }))} />
            <span className="hint">Sections 23, 26 and 28 copied from the spec book. Mark pages with “--- page 211 ---”.</span>
          </label>
          {loaded && (
            <label className="check">
              <input type="checkbox" checked={compareUpload} onChange={(e) => setCompareUpload(e.target.checked)} />
              This is an addendum: compare it with {loaded.project}
            </label>
          )}
          <p className="hint">Files are read in your browser and are not uploaded anywhere.</p>
          <button type="submit" className="btn btn-primary">
            Run the check
          </button>
        </form>
      )}

      <div className="tabs" role="group" aria-label="Documents">
        {DATASETS.map((d) => (
          <button key={d.key} type="button" className="tab" aria-pressed={loaded?.key === d.key} onClick={() => open(d.key)}>
            {d.label}
          </button>
        ))}
        {loaded?.key === 'upload' && (
          <button type="button" className="tab" aria-pressed>
            Your documents
          </button>
        )}
      </div>

      {loaded && <p className="dataset">{loaded.label}</p>}
      {error && (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      )}
      {result && 'error' in result && (
        <p className="banner banner-error" role="alert">
          {result.error}
        </p>
      )}
      {!loaded && !error && <p className="muted">Loading the sample bid set…</p>}

      {accuracy && loaded?.ms != null && (
        <p className="banner banner-info">
          Caught <strong>{accuracy.findingsCaught} of {accuracy.findingsExpected}</strong> planted errors with <strong>{accuracy.falseFindings} false alarms</strong> across{' '}
          {stats?.equipment} units, in {Math.max(1, Math.round(loaded.ms))} ms. The schedules use the mixed formatting real ones do: “3-#8 &amp; 1-#12G”, “40A”, “480/277V, 3Ø”,
          tags written “EF 3-01”.
        </p>
      )}

      {a && stats && (
        <>
          <dl className="stats">
            <div>
              <dt>Equipment checked</dt>
              <dd>{stats.equipment}</dd>
              <span className="hint">against {stats.circuits} equipment circuits</span>
            </div>
            <div className={stats.mustFix ? 'stat-bad' : undefined}>
              <dt>Must fix</dt>
              <dd>{stats.mustFix}</dd>
              <span className="hint">wrong voltage, oversized breaker, small wire, no feed</span>
            </div>
            <div className={stats.check ? 'stat-warn' : undefined}>
              <dt>To check</dt>
              <dd>{stats.check}</dd>
              <span className="hint">likely errors worth a look</span>
            </div>
            <div className={stats.gaps ? 'stat-bad' : undefined}>
              <dt>Scope gaps</dt>
              <dd>{stats.gaps}</dd>
              <span className="hint">items no division carries</span>
            </div>
            <div className={stats.overlaps ? 'stat-warn' : undefined}>
              <dt>Priced twice</dt>
              <dd>{stats.overlaps}</dd>
              <span className="hint">items two divisions both carry</span>
            </div>
            <div>
              <dt>RFIs drafted</dt>
              <dd>{stats.rfis}</dd>
              <span className="hint">with both documents cited</span>
            </div>
          </dl>

          {diff && loaded?.previous && <Changes diff={diff} previousLabel={loaded.previous.label} />}

          <div className="tabs" role="tablist" aria-label="Views">
            {tabs.map(([k, label]) => (
              <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`view-${k}`} className="tab" onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>

          {tab === 'coordination' && (
            <div className="workspace" role="tabpanel" id="view-coordination" aria-labelledby="tab-coordination">
              <CoordinationTable rows={rows} selected={tag} onSelect={setSelectedTag} />
              <aside className="detail-panel" aria-label="Evidence">
                {row ? <RowDetail row={row} /> : <p className="muted">Select a row to see both documents.</p>}
              </aside>
            </div>
          )}

          {tab === 'responsibility' && (
            <div role="tabpanel" id="view-responsibility" aria-labelledby="tab-responsibility">
              {a.cells.length === 0 ? (
                <p className="banner banner-info">No responsibility language found. Add spec text from Divisions 23, 26 and 28 to check scope splits.</p>
              ) : (
                <div className="workspace">
                  <ResponsibilityMatrix cells={a.cells} equipment={a.equipment} selected={cellId} onSelect={setSelectedCell} />
                  <aside className="detail-panel" aria-label="Spec language">
                    {cell ? <CellDetail cell={cell} equipment={a.equipment} /> : <p className="muted">Select a cell to see the spec language.</p>}
                  </aside>
                </div>
              )}
              <UnclearList unclear={a.unclear} reviews={reviews} onAsk={ask} onAccept={accept} onDismiss={dismiss} />
            </div>
          )}

          {tab === 'scope' && letter && (
            <div role="tabpanel" id="view-scope" aria-labelledby="tab-scope">
              <ScopeLetterView letter={letter} project={loaded!.project} onTrade={setTrade} onChoice={(k, v) => setChoices((c) => ({ ...c, [k]: v }))} />
            </div>
          )}

          {tab === 'rfis' && (
            <div role="tabpanel" id="view-rfis" aria-labelledby="tab-rfis">
              <RfiList rfis={a.rfis} project={loaded!.project} />
            </div>
          )}
        </>
      )}

      {reportOpen && a && loaded && <Report a={a} project={loaded.project} diff={diff} onClose={() => setReportOpen(false)} />}

      <footer className="footer">
        <p>
          Checks use 75 °C copper ampacity (NEC Table 310.16), breaker between nameplate MCA and MOCP (NEC 440.22), and nameplate-to-system voltage
          matching. It flags what to verify; the engineer of record decides. Sample data is synthetic.
        </p>
      </footer>
    </div>
  );
}
