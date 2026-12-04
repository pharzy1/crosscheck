import { useCallback, useEffect, useMemo, useState } from 'react';
import { analyze, type Analysis, type BidSet } from '../core/analyze.ts';
import { InputFormatError } from '../core/csv.ts';
import { diffAnalyses } from '../core/diff.ts';
import { scopeLetter, type Carry, type Trade } from '../core/scope.ts';
import type { ResponsibilityClaim, SheetText, UndefinedParty, UnclearSentence } from '../core/types.ts';
import { XlsxError } from '../core/xlsx.ts';
import { buildRequest, type Reading } from '../llm/request.ts';
import { Changes } from './Changes.tsx';
import { CoordinationTable, RowDetail } from './Coordination.tsx';
import { CrossChecks, NoteQuestions, TopFindings } from './Quoted.tsx';
import { Report } from './Report.tsx';
import { CellDetail, cellKey, ResponsibilityMatrix, UndefinedParties, unclearKey, UnclearList, type ReviewState } from './Responsibility.tsx';
import { RfiList } from './Rfis.tsx';
import { ScopeLetterView } from './ScopeLetter.tsx';
import { SheetViewer, type Mark, type SheetView } from './SheetViewer.tsx';
import { AiCached } from './AiCached.tsx';
import { fileOf, readDocuments, type InFile, type ReadResult } from './readDocs.ts';
import { openPdf } from './pdf.ts';
import { canonicalTag } from '../core/schedules.ts';

type Tab = 'coordination' | 'cross' | 'responsibility' | 'scope' | 'rfis';

/** The scope letter and the addendum comparison are experimental: shown only with ?labs in the URL. */
const LABS = typeof location !== 'undefined' && new URLSearchParams(location.search).has('labs');
/** The public demo is a static build: no server, so the AI reader and the reviewer are off. */
const STATIC = __STATIC_DEMO__;
const REPO = 'https://github.com/pharzy1/crosscheck';
type DatasetKey = 'yavapai' | 'upload';

interface Loaded {
  key: DatasetKey;
  label: string;
  project: string;
  set: BidSet;
  /** The earlier issue this one is compared against. */
  previous: { label: string; set: BidSet } | null;
  /** How long a full check of this set took, measured when it was loaded. */
  ms: number | null;
  /** When read from PDFs: the documents, where each row came from, and what was found. */
  read: ReadResult | null;
  /** The official posting of a hosted public bid set. */
  source?: string;
}

/** Real public bid documents hosted with the app, unchanged, each with a link to its official posting. */
const REAL_SETS = {
  yavapai: {
    dir: 'yavapai-fair-street',
    title: 'Yavapai County HVAC Upgrades, Fair Street (Prescott, AZ)',
    detail: '39 sheets, construction documents, November 2024',
    source: 'https://www.yavapaiaz.gov/files/sharedassets/public/v/1/bids/facilites/hvac-system-upgrade/11.6.24-fair-street-hvac-upgrades.pdf',
  },
} as const;

async function realPdf(dir: string, name: string): Promise<InFile> {
  const res = await fetch(`${import.meta.env.BASE_URL}real/${dir}/${name}`);
  if (!res.ok) throw new Error(`Couldn't load ${name}.`);
  return { name, data: await res.arrayBuffer() };
}

/** Run `f` once and share the result; a failure is forgotten so the next call retries. */
function once<T>(f: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () =>
    (p ??= f().catch((e: unknown) => {
      p = null;
      throw e;
    }));
}

/**
 * The hosted set's reading, made from the same PDF with the same code when the demo was built
 * (scripts/read-demo.ts), so the findings show without first downloading the 5 MB PDF. The PDF itself is
 * fetched on the first "View on the drawing". Without a build-time reading (dev), the PDF is read here.
 */
async function loadDataset(key: Exclude<DatasetKey, 'upload'>): Promise<Loaded> {
  const set = REAL_SETS[key];
  const doc = once(async () => openPdf((await realPdf(set.dir, 'drawings.pdf')).data));
  let read: ReadResult;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}real/${set.dir}/reading.json`);
    if (!res.ok) throw new Error(String(res.status));
    const built = (await res.json()) as Omit<ReadResult, 'pdfs' | 'provenance'> & { pdfs: string[] };
    read = { ...built, provenance: built.set.provenance as ReadResult['provenance'], pdfs: built.pdfs.map((name) => ({ name, doc })) };
  } catch {
    read = await readDocuments([await realPdf(set.dir, 'drawings.pdf')], []);
  }
  return { key, label: `${set.title}: ${set.detail}. Public bid documents.`, project: set.title, set: read.set, previous: null, ms: read.ms, read, source: set.source };
}

function message(e: unknown): string {
  if (e instanceof InputFormatError || e instanceof XlsxError || e instanceof Error) return e.message;
  return String(e);
}

const DATASETS: { key: Exclude<DatasetKey, 'upload'>; label: string }[] = [
  { key: 'yavapai', label: 'Yavapai County HVAC (real, 39 sheets)' },
];

export function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('coordination');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedCell, setSelectedCell] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<ResponsibilityClaim[]>([]);
  const [reviews, setReviews] = useState<Record<string, ReviewState | undefined>>({});
  const [files, setFiles] = useState<{ drawings: File[]; specs: File[] }>({ drawings: [], specs: [] });
  const [busy, setBusy] = useState<string | null>('Reading the drawings…');
  const [sheetView, setSheetView] = useState<SheetView | null>(null);
  const [compareUpload, setCompareUpload] = useState(false);
  const [useAi, setUseAi] = useState(false);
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
      setBusy('Reading the drawings…');
      loadDataset(key)
        .then(show, (e: unknown) => setError(message(e)))
        .finally(() => setBusy(null));
    },
    [show],
  );

  useEffect(() => {
    // Open on the drawings themselves; if the PDF reader can't load (offline, blocked CDN), fall back to the same set as spreadsheets.
    loadDataset('yavapai')
      .then(show, (e: unknown) => setError(message(e)))
      .finally(() => setBusy(null));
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
    if (!LABS || !a || !loaded?.previous) return null;
    try {
      return diffAnalyses(analyze(loaded.previous.set), a);
    } catch {
      return null;
    }
  }, [a, loaded]);

  const letter = useMemo(
    () => (a && LABS ? scopeLetter(trade, a.cells.filter((c) => c.claims.length > 0), a.unclear, a.coordination.findings, a.rfis, a.equipment, choices) : null),
    [a, trade, choices],
  );

  const rows = a?.coordination.rows ?? [];
  const tag = selectedTag ?? a?.coordination.findings[0]?.tag ?? rows[0]?.tag ?? null;
  const row = rows.find((r) => r.tag === tag) ?? null;
  const disputed = a?.cells.filter((c) => (c.status === 'gap' || c.status === 'overlap' || c.status === 'ambiguous' || c.status === 'conflict') && c.severity !== 'info') ?? [];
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
      overlaps: new Set(a.cells.filter((c) => (c.status === 'overlap' || c.status === 'ambiguous' || c.status === 'conflict') && c.severity !== 'info').map((c) => c.item)).size,
      rfis: a.rfis.length,
    };
  }, [a]);

  async function runUploads() {
    if (files.drawings.length === 0) {
      setError('Choose the drawings (PDF) or the equipment and panel schedules (CSV or Excel). Specifications are optional.');
      return;
    }
    setBusy('Reading the documents…');
    try {
      const read = await readDocuments(await Promise.all(files.drawings.map(fileOf)), await Promise.all(files.specs.map(fileOf)), useAi && !STATIC);
      const names = [...files.drawings, ...files.specs].map((f) => f.name);
      const next: Loaded = {
        key: 'upload',
        label: `${names.join(', ')}${files.specs.length ? '' : ' (no specifications)'}${compareUpload && loaded ? `, compared with ${loaded.project}` : ''}`,
        project: files.drawings[0]!.name.replace(/\.(pdf|csv|xlsx)$/i, ''),
        set: read.set,
        previous: compareUpload && loaded ? { label: loaded.project, set: loaded.set } : null,
        ms: read.ms,
        read: read.pdfs.length ? read : null,
      };
      analyze(next.set); // surface format errors before replacing the current set
      show(next);
      setUploadOpen(false);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  }

  function showSheet(which: 'equipment' | 'circuit', focus: string[], label: string) {
    if (!row || !loaded?.read) return;
    const key = which === 'equipment' ? `eq:${canonicalTag(row.equipment!.tag)}` : `ckt:${row.circuit!.panel}:${row.circuit!.circuit}`;
    const prov = loaded.read.provenance[key];
    if (!prov) return;
    const src = loaded.read.pdfs[prov.doc]!;
    const marks: Mark[] = [{ box: prov.row, kind: 'row' }, ...Object.entries(prov.fields).map(([name, box]): Mark => ({ box, kind: focus.includes(name) ? 'cited' : 'field', label: name }))];
    setSheetView({ doc: src.doc, docName: src.name, sheet: prov.sheet, page: prov.page, marks, label });
  }

  /** Open the sheet a drawing-note claim came from, with its item, role and party phrases outlined. */
  function showClaim(c: ResponsibilityClaim) {
    if (!c.at || !loaded?.read) return;
    const src = loaded.read.pdfs[c.at.doc ?? 0];
    if (!src) return;
    const box = (label: string) => c.at!.quotes.find((q) => q.label === label)?.box;
    const marks: Mark[] = [{ box: box('sentence')!, kind: 'row' }];
    for (const [label, name] of [['item', 'Item'], ['role', 'Role'], ['party', 'Party']] as const) {
      const b = box(label);
      if (b && b.page === c.at.page) marks.push({ box: b, kind: 'cited', label: name });
    }
    setSheetView({ doc: src.doc, docName: src.name, sheet: c.at.sheet, page: c.at.page, marks, label: `${c.item}: ${c.role} (${c.source.location})` });
  }

  /** Open the sheet a quoted phrase or schedule value is on, with it outlined. */
  function showBox(t: { sheet: string; box: SheetText['box']; doc?: number }, label: string, field = 'Quote') {
    const src = loaded?.read?.pdfs[t.doc ?? 0];
    if (!src) return;
    setSheetView({ doc: src.doc, docName: src.name, sheet: t.sheet, page: t.box.page, marks: [{ box: t.box, kind: 'cited', label: field }], label });
  }

  /** Open the page these cites are on, with a red box on every cell and phrase and the rows they belong to shaded. */
  function showCites(cites: SheetText[], label: string) {
    const first = cites[0];
    const src = first && loaded?.read?.pdfs[first.doc ?? 0];
    if (!first || !src) return;
    const marks = cites.map((c): Mark => (c.row ? { box: c.box, kind: 'row' } : { box: c.box, kind: 'cited', label: c.text.length > 40 ? `${c.text.slice(0, 38)}…` : c.text }));
    setSheetView({ doc: src.doc, docName: src.name, sheet: first.sheet, page: first.box.page, marks, label });
  }

  /** Start fetching the drawings when someone is about to open one. */
  const prefetch = () => void loaded?.read?.pdfs[0]?.doc().catch(() => undefined);

  // Once the findings are on screen, fetch the drawings in the background so the first "View on the drawing" is quick.
  // Skipped when the browser asks to save data; the PDF then loads on the first tap.
  useEffect(() => {
    const src = loaded?.read?.pdfs[0];
    if (!src || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const t = window.setTimeout(() => void src.doc().catch(() => undefined), 1500);
    return () => window.clearTimeout(t);
  }, [loaded]);

  function showParty(u: UndefinedParty) {
    const src = loaded?.read?.pdfs[0];
    if (!src) return;
    setSheetView({ doc: src.doc, docName: src.name, sheet: u.sheet, page: u.quote.box.page, marks: [{ box: u.quote.box, kind: 'cited', label: 'Named' }], label: `${u.name}: named, scope not defined` });
  }

  async function ask(u: UnclearSentence) {
    if (STATIC) return;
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
        ...(a.cross.length ? [['cross', `Three schedules (${a.cross.filter((f) => f.severity !== 'info').length})`] as [Tab, string]] : []),
        ['responsibility', `Responsibility (${disputed.length + a.unclear.length + a.undefinedParties.length + a.questions.length})`],
        ...(LABS ? [['scope', 'Scope letter'] as [Tab, string]] : []),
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
            <span>Drawings or schedules</span>
            <input type="file" multiple accept=".pdf,.csv,.xlsx,application/pdf" onChange={(e) => setFiles((f) => ({ ...f, drawings: [...(e.target.files ?? [])] }))} />
            <span className="hint">The mechanical and electrical drawing PDFs as exported from CAD, or the equipment and panel schedules as CSV or Excel. Several files are fine.</span>
          </label>
          <label className="field">
            <span>Specifications (optional)</span>
            <input type="file" multiple accept=".pdf,.txt,application/pdf,text/plain" onChange={(e) => setFiles((f) => ({ ...f, specs: [...(e.target.files ?? [])] }))} />
            <span className="hint">Divisions 23, 26 and 28 of the spec book, as PDF or text.</span>
          </label>
          {!STATIC && (
            <label className="check">
              <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
              Read schedules the layout rules can't with AI (Claude). Every value is checked against the PDF; uses API credits.
            </label>
          )}
          {loaded && LABS && (
            <label className="check">
              <input type="checkbox" checked={compareUpload} onChange={(e) => setCompareUpload(e.target.checked)} />
              This is an addendum: compare it with {loaded.project}
            </label>
          )}
          <p className="hint">
            {useAi && !STATIC
              ? 'Files are read in your browser. The text of sheets the layout rules can’t read is sent to the server and to Anthropic’s API; nothing is stored.'
              : 'Files are read in your browser and are not uploaded anywhere.'}
          </p>
          <button type="submit" className="btn btn-primary" disabled={busy !== null}>
            {busy ?? 'Run the check'}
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

      {loaded && (
        <p className="dataset">
          {loaded.label}
          {loaded.source && (
            <>
              {' '}
              <a href={loaded.source} target="_blank" rel="noreferrer">
                Official posting
              </a>
              . Findings are possible conflicts between the documents, to verify on the sheets.
            </>
          )}
        </p>
      )}
      {busy && (
        <p className="banner banner-info" role="status">
          {busy}
        </p>
      )}
      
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
      


      {a && <TopFindings rfis={a.rfis} onShow={loaded?.read ? showCites : undefined} onIntent={prefetch} />}
      {loaded?.read && <ReadSummary read={loaded.read} aiCached={loaded.key === 'yavapai' ? loaded.set : null} />}

      {a && stats && (
        <>
          <dl className="stats">
            <div>
              <dt>Equipment checked</dt>
              <dd>{stats.equipment}</dd>
              <span className="hint">against {stats.circuits} equipment circuits</span>
            </div>
            <div className={stats.mustFix ? 'stat-bad' : undefined}>
              <dt>Conflicts</dt>
              <dd>{stats.mustFix}</dd>
              <span className="hint">wrong voltage, oversized breaker, small wire, no feed</span>
            </div>
            <div className={stats.check ? 'stat-warn' : undefined}>
              <dt>To verify</dt>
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

          {a.coordination.findings
            .filter((f) => f.code === 'no_panel_schedules')
            .map((f) => (
              <p key={f.id} className="banner banner-info" role="status">
                <strong>{f.title}</strong> {f.detail}
              </p>
            ))}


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
                {row ? (
                  <RowDetail
                    row={row}
                    onShowSheet={loaded?.read ? showSheet : undefined}
                    onSheet={{
                      equipment: !!(row.equipment && loaded?.read?.provenance[`eq:${canonicalTag(row.equipment.tag)}`]),
                      circuit: !!(row.circuit && loaded?.read?.provenance[`ckt:${row.circuit.panel}:${row.circuit.circuit}`]),
                    }}
                  />
                ) : (
                  <p className="muted">Select a row to see both documents.</p>
                )}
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
                    {cell ? (
                      <CellDetail cell={cell} equipment={a.equipment} onShowClaim={loaded?.read ? showClaim : undefined} onShowBox={loaded?.read ? showBox : undefined} />
                    ) : (
                      <p className="muted">Select a cell to see the language it rests on.</p>
                    )}
                  </aside>
                </div>
              )}
              <UndefinedParties parties={a.undefinedParties} onShow={loaded?.read ? showParty : undefined} onShowSupport={loaded?.read ? showBox : undefined} />
              <NoteQuestions questions={a.questions} onShow={loaded?.read ? showBox : undefined} />
              <UnclearList unclear={a.unclear} reviews={reviews} onAsk={STATIC ? undefined : ask} onAccept={accept} onDismiss={dismiss} />
            </div>
          )}

          {tab === 'scope' && letter && (
            <div role="tabpanel" id="view-scope" aria-labelledby="tab-scope">
              <ScopeLetterView letter={letter} project={loaded!.project} onTrade={setTrade} onChoice={(k, v) => setChoices((c) => ({ ...c, [k]: v }))} />
            </div>
          )}

          {tab === 'cross' && (
            <div role="tabpanel" id="view-cross" aria-labelledby="tab-cross">
              <CrossChecks findings={a.cross} onShow={loaded?.read ? showBox : undefined} />
            </div>
          )}

          {tab === 'rfis' && (
            <div role="tabpanel" id="view-rfis" aria-labelledby="tab-rfis">
              <RfiList rfis={a.rfis} project={loaded!.project} />
            </div>
          )}
        </>
      )}

      {reportOpen && a && loaded && <Report a={a} project={loaded.project} source={loaded.source} diff={diff} onClose={() => setReportOpen(false)} onShow={loaded.read ? (c, l) => { setReportOpen(false); showCites(c, l); } : undefined} />}
      {sheetView && <SheetViewer view={sheetView} onClose={() => setSheetView(null)} />}

      <footer className="footer">
        <p className="footer-main">
          <strong>Candidates for the engineer of record to confirm, not verdicts.</strong> Drawings:{' '}
          <a href={REAL_SETS.yavapai.source} target="_blank" rel="noreferrer">
            official Yavapai County posting
          </a>
          , hosted unchanged. Code:{' '}
          <a href={REPO} target="_blank" rel="noreferrer">
            github.com/pharzy1/crosscheck
          </a>
          . Built by Pharrel Anokye-Adisi. No analytics, no tracking.
        </p>
        <p>
          Checks compare the breaker with the nameplate MCA and MOCP (cited: NEC 440.22 for units with a compressor, 110.3(B) for all units), conductors with
          NEC Table 310.16 at the basis the set states (the 75 °C column when it states none; 110.14(C)), and nameplate with system voltage. Verify every
          citation against the adopted edition.
        </p>
      </footer>
    </div>
  );
}

/** What was read from the PDFs: every schedule found, on which sheet, and how many rows. */
function ReadSummary({ read, aiCached }: { read: ReadResult; aiCached: BidSet | null }) {
  const units = read.tables.filter((t) => t.kind === 'equipment').reduce((n, t) => n + t.rows, 0);
  const circuits = read.tables.filter((t) => t.kind === 'panel').reduce((n, t) => n + t.rows, 0);
  return (
    <details className="panel read-summary">
      <summary>
        <strong>Read from the drawings:</strong> {read.tables.length} schedules, {units} equipment rows and {circuits} circuits, in {Math.max(1, Math.round(read.ms))} ms
        {read.builtAt ? ` (read from the PDF when this demo was built, ${read.builtAt})` : ''}. Every value links back to the sheet it came from.
      </summary>
      <ul>
        {read.tables.map((t, i) => (
          <li key={i}>
            <span className="mono">{t.sheet}</span> {t.title}: {t.rows} {t.kind === 'panel' ? 'circuits' : 'units'} <span className="muted">({t.docName}, page {t.page})</span>
          </li>
        ))}
      </ul>
      {read.ai.pages.length > 0 && (
        <p className="hint">
          The AI reader read {read.ai.pages.length} sheet{read.ai.pages.length === 1 ? '' : 's'} the layout rules couldn't (pages {read.ai.pages.join(', ')}). It returns word
          positions, not text: every value above was rebuilt from the PDF itself.{' '}
          {read.ai.rejected.length > 0 ? `${read.ai.rejected.length} cell${read.ai.rejected.length === 1 ? '' : 's'} failed verification and were left out.` : 'Every cell it returned passed verification.'}
        </p>
      )}
      {read.ai.rejected.length > 0 && (
        <ul className="rejected">
          {read.ai.rejected.slice(0, 20).map((r, i) => (
            <li key={i}>
              Page {r.page}, {r.kind}: {r.reason} <span className="muted">({r.text})</span>
            </li>
          ))}
        </ul>
      )}
      {read.ai.off && <p className="hint">{read.ai.off}</p>}
      {aiCached && <AiCached set={aiCached} />}
      {read.notes.map((n) => (
        <p key={n} className="hint">
          {n}
        </p>
      ))}
    </details>
  );
}
