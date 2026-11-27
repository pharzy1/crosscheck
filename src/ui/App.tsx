import { useEffect, useMemo, useState } from 'react';
import { analyze, type Analysis, type BidSet } from '../core/analyze.ts';
import { InputFormatError, parseCsv } from '../core/csv.ts';
import type { ResponsibilityClaim, UnclearSentence } from '../core/types.ts';
import { readXlsxRows, XlsxError } from '../core/xlsx.ts';
import { buildRequest, type Reading } from '../llm/request.ts';
import { CoordinationTable, RowDetail } from './Coordination.tsx';
import { CellDetail, cellKey, ResponsibilityMatrix, unclearKey, UnclearList, type ReviewState } from './Responsibility.tsx';
import { RfiList } from './Rfis.tsx';

type Tab = 'coordination' | 'responsibility' | 'rfis';

interface Loaded {
  label: string;
  project: string;
  set: BidSet;
}

const SAMPLE_PROJECT = 'Medical office building, bid set (synthetic sample)';

async function sample(path: string): Promise<string> {
  const res = await fetch(`${import.meta.env.BASE_URL}samples/${path}`);
  if (!res.ok) throw new Error(`Couldn't load the sample file ${path}.`);
  return res.text();
}

async function loadSample(): Promise<Loaded> {
  const [mech, panels, specs] = await Promise.all([sample('mechanical-schedule.csv'), sample('panel-schedules.csv'), sample('specs.txt')]);
  return {
    label: 'Sample bid set: M-601 equipment schedule, E-601/E-602 panel schedules, 7 spec sections (synthetic data)',
    project: SAMPLE_PROJECT,
    set: { mechanical: parseCsv(mech), panels: parseCsv(panels), specs },
  };
}

async function readRows(file: File): Promise<string[][]> {
  return /\.xlsx$/i.test(file.name) ? readXlsxRows(await file.arrayBuffer()) : parseCsv(await file.text());
}

function message(e: unknown): string {
  if (e instanceof InputFormatError || e instanceof XlsxError || e instanceof Error) return e.message;
  return String(e);
}

export function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('coordination');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedCell, setSelectedCell] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<ResponsibilityClaim[]>([]);
  const [reviews, setReviews] = useState<Record<string, ReviewState | undefined>>({});
  const [files, setFiles] = useState<{ mech: File | null; panels: File | null; specs: File | null }>({ mech: null, panels: null, specs: null });
  const [uploadOpen, setUploadOpen] = useState(false);

  useEffect(() => {
    loadSample().then(setLoaded, (e: unknown) => setError(message(e)));
  }, []);

  const result = useMemo<{ analysis: Analysis } | { error: string } | null>(() => {
    if (!loaded) return null;
    try {
      return { analysis: analyze(loaded.set, accepted) };
    } catch (e) {
      return { error: message(e) };
    }
  }, [loaded, accepted]);
  const a = result && 'analysis' in result ? result.analysis : null;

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
        label: `${files.mech.name}, ${files.panels.name}${files.specs ? `, ${files.specs.name}` : ' (no spec text)'}`,
        project: files.mech.name.replace(/\.(csv|xlsx)$/i, ''),
        set: { mechanical, panels, specs },
      };
      analyze(next.set); // surface format errors before replacing the current set
      setLoaded(next);
      setAccepted([]);
      setReviews({});
      setSelectedTag(null);
      setSelectedCell(null);
      setError(null);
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

  return (
    <div className="app">
      <header className="masthead">
        <div>
          <h1>Crosscheck</h1>
          <p className="tagline">Mechanical–electrical coordination for bid sets: does every unit have the right circuit, and does every trade know it's theirs?</p>
        </div>
        <div className="row">
          {loaded?.project !== SAMPLE_PROJECT && (
            <button type="button" className="btn" onClick={() => loadSample().then((s) => { setLoaded(s); setAccepted([]); setReviews({}); setSelectedTag(null); setSelectedCell(null); setError(null); }, (e: unknown) => setError(message(e)))}>
              Back to the sample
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
          <p className="hint">Files are read in your browser and are not uploaded anywhere.</p>
          <button type="submit" className="btn btn-primary">
            Run the check
          </button>
        </form>
      )}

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

          <div className="tabs" role="tablist" aria-label="Views">
            {(
              [
                ['coordination', `Schedules (${a.coordination.findings.length})`],
                ['responsibility', `Responsibility (${disputed.length + a.unclear.length})`],
                ['rfis', `RFIs (${a.rfis.length})`],
              ] as const
            ).map(([k, label]) => (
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

          {tab === 'rfis' && (
            <div role="tabpanel" id="view-rfis" aria-labelledby="tab-rfis">
              <RfiList rfis={a.rfis} project={loaded!.project} />
            </div>
          )}
        </>
      )}

      <footer className="footer">
        <p>
          Checks use 75 °C copper ampacity (NEC Table 310.16), breaker between nameplate MCA and MOCP (NEC 440.22), and nameplate-to-system voltage
          matching. It flags what to verify; the engineer of record decides. Sample data is synthetic.
        </p>
      </footer>
    </div>
  );
}
