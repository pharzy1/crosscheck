import type { BidSet } from '../core/analyze.ts';
import { InputFormatError, parseCsv } from '../core/csv.ts';
import type { NotedAirflow } from '../core/drawingNotes.ts';
import { readSheets } from '../core/readSheets.ts';
import type { NoteQuestion, ResponsibilityClaim, SheetText, UndefinedParty } from '../core/types.ts';
import { pagePrompt, pageWordList, schedulePages, verifyReading, type PageReading, type Rejected } from '../core/aiTables.ts';
import { CONN_HEADER, MECH_HEADER, PANEL_HEADER, specTextFrom, type Airflow, type FoundTable, type Provenance, type Word } from '../core/pdfTables.ts';
import { parseMechanicalSchedule, parsePanelSchedules } from '../core/schedules.ts';
import { readXlsxRows } from '../core/xlsx.ts';
import { openPdf, pdfWords, type PdfDoc } from './pdf.ts';

export interface InFile {
  name: string;
  data: ArrayBuffer;
}

export interface PdfSource {
  name: string;
  /** The opened PDF. For a reading made at build time, this fetches and opens the PDF on first use. */
  doc: () => Promise<PdfDoc>;
}

export interface ReadResult {
  set: BidSet;
  pdfs: PdfSource[];
  /** Where each schedule row came from, keyed "eq:TAG" / "ckt:PANEL:CIRCUIT", with the index of its PDF. */
  provenance: Record<string, Provenance & { doc: number }>;
  tables: (FoundTable & { docName: string })[];
  notes: string[];
  ms: number;
  /** Set when this reading was made from the same PDF when the demo was built, not in this browser. */
  builtAt?: string;
  /** The AI reader: which pages it read, and every cell it returned that failed verification. */
  ai: { pages: number[]; rejected: (Rejected & { docName: string })[]; off: string | null };
}

/** Pages the layout reader couldn't make sense of but that clearly hold schedules: read them with the AI reader. */
async function readWithAi(words: Word[], pageCount: number, done: Set<number>, sheetOf: (p: number) => string) {
  const pages = schedulePages(words, pageCount).filter((p) => !done.has(p));
  const out: { page: number; mechanical: string[][]; panels: string[][]; provenance: Record<string, Provenance>; rejected: Rejected[] }[] = [];
  for (const p of pages) {
    const pw = pageWordList(words, p);
    const res = await fetch('/api/extract', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page: pagePrompt(pw) }) });
    const body = (await res.json().catch(() => ({}))) as { reading?: PageReading; error?: string };
    if (!res.ok || !body.reading) return { pages: out.map((o) => o.page), out, off: body.error ?? `The AI schedule reader couldn't be reached (${res.status}).` };
    out.push({ page: p, ...verifyReading(body.reading, pw, p, sheetOf(p)) });
  }
  return { pages, out, off: null };
}

const isPdf = (f: InFile) => /\.pdf$/i.test(f.name) || new TextDecoder().decode(f.data.slice(0, 5)) === '%PDF-';
const isXlsx = (f: InFile) => /\.xlsx$/i.test(f.name);

/** Re-emit a CSV/Excel schedule in the same columns the PDF reader produces, so files of both kinds can be combined. */
function canonicalMech(rows: string[][]): string[][] {
  return parseMechanicalSchedule(rows).map((e) => [
    e.tag,
    e.description,
    e.areaServed,
    e.voltsText,
    String(e.phase),
    e.mca === null ? '' : String(e.mca),
    e.mocp === null ? '' : String(e.mocp),
    e.rating,
    e.disconnect === 'unknown' ? '' : e.disconnect,
    /^Mechanical\b/.test(e.source.document) ? '' : (e.source.document.split(' ')[0] ?? ''),
    e.remarks,
  ]);
}

function canonicalPanels(rows: string[][]): string[][] {
  return parsePanelSchedules(rows).map((c) => [c.panel, c.sheet, c.systemText, c.circuit, c.description, String(c.breaker), String(c.poles), c.wireText, '']);
}

/** Read drawings (PDF) or schedules (CSV/Excel), and specs (PDF or text), into one bid set. */
/** `useAi`: send sheets the layout rules can't read to the AI reader. Off unless the user asks, since it spends API credits. */
/** `open`: how to open a PDF; the build-time reader (scripts/read-demo.ts) passes pdf.js's Node build. */
export async function readDocuments(drawings: InFile[], specs: InFile[], useAi = false, open: (data: ArrayBuffer) => Promise<PdfDoc> = openPdf): Promise<ReadResult> {
  const t0 = performance.now();
  const mechanical: string[][] = [];
  const panels: string[][] = [];
  const pdfs: PdfSource[] = [];
  const provenance: ReadResult['provenance'] = {};
  const tables: ReadResult['tables'] = [];
  const notes: string[] = [];
  const ai: ReadResult['ai'] = { pages: [], rejected: [], off: null };
  const noteClaims: ResponsibilityClaim[] = [];
  const undefinedParties: UndefinedParty[] = [];
  const noteQuestions: NoteQuestion[] = [];
  let provideDefinition: SheetText | null = null;
  const airflow: Airflow[] = [];
  const connections: string[][] = [];
  const connectionNotes: { disconnects: SheetText[]; conductors: SheetText[]; wireHeader?: SheetText; circuitMarks: Record<string, SheetText[]>; reuse: SheetText[] } = { disconnects: [], conductors: [], circuitMarks: {}, reuse: [] };
  const notedAirflow: NotedAirflow[] = [];
  const atDoc = (t: SheetText, doc: number): SheetText => ({ ...t, doc });

  for (const f of drawings) {
    if (isPdf(f)) {
      const doc = await open(f.data);
      const words = await pdfWords(doc);
      // Schedules, drawing notes, airflow and the connection schedule, read the same way the tests read them.
      const read = readSheets(words, doc.numPages);
      const x = read.schedules;
      const sheets = read.set;
      const index = pdfs.push({ name: f.name, doc: () => Promise.resolve(doc) }) - 1;
      noteClaims.push(...(sheets.noteClaims ?? []).map((c) => ({ ...c, at: c.at ? { ...c.at, doc: index } : undefined })));
      undefinedParties.push(...(sheets.undefinedParties ?? []).map((u) => ({ ...u, support: u.support?.map((q) => atDoc(q, index)) })));
      noteQuestions.push(...(sheets.noteQuestions ?? []).map((q) => ({ ...q, quotes: q.quotes.map((t) => atDoc(t, index)) })));
      provideDefinition ??= sheets.provideDefinition ? atDoc(sheets.provideDefinition, index) : null;
      notedAirflow.push(...(sheets.notedAirflow ?? []).map((n) => ({ ...n, quote: atDoc(n.quote, index), scope: n.scope.map((t) => atDoc(t, index)) })));
      airflow.push(...(sheets.airflow ?? []));
      connections.push(...(sheets.connections ?? []).slice(1));
      for (const [k, p] of Object.entries(sheets.provenance ?? {})) if (k.startsWith('conn:')) provenance[k] = { ...p, doc: index };
      const cn = sheets.connectionNotes;
      if (cn) {
        connectionNotes.disconnects.push(...(cn.disconnects ?? []).map((t) => atDoc(t, index)));
        connectionNotes.conductors.push(...(cn.conductors ?? []).map((t) => atDoc(t, index)));
        if (cn.wireHeader) connectionNotes.wireHeader ??= atDoc(cn.wireHeader, index);
        connectionNotes.reuse.push(...(cn.reuse ?? []).map((t) => atDoc(t, index)));
        for (const [k, v] of Object.entries(cn.circuitMarks ?? {})) connectionNotes.circuitMarks[k] = v.map((t) => atDoc(t, index));
      }
      const conn = { tables: read.connectionTables };
      tables.push(...conn.tables.map((t) => ({ ...t, kind: 'connection' as const, docName: f.name })));
      mechanical.push(...x.mechanical.slice(1));
      panels.push(...x.panels.slice(1));
      for (const [k, p] of Object.entries(x.provenance)) provenance[k] = { ...p, doc: index };
      tables.push(...x.tables.map((t) => ({ ...t, docName: f.name })));
      const sheetOf = (p: number) => x.tables.find((t) => t.page === p)?.sheet ?? `p. ${p}`;
      const viaAi = useAi && !__STATIC_DEMO__ ? await readWithAi(words, doc.numPages, new Set(x.tables.map((t) => t.page)), sheetOf) : { pages: [], out: [], off: null };
      ai.pages.push(...viaAi.pages);
      ai.off ??= viaAi.off;
      for (const o of viaAi.out) {
        mechanical.push(...o.mechanical);
        panels.push(...o.panels);
        for (const [k, p] of Object.entries(o.provenance)) provenance[k] ??= { ...p, doc: index };
        ai.rejected.push(...o.rejected.map((r) => ({ ...r, docName: f.name })));
        if (o.mechanical.length) tables.push({ kind: 'equipment', title: 'Equipment schedule (AI-read, every value verified)', sheet: o.mechanical[0]![9] ?? `p. ${o.page}`, page: o.page, rows: o.mechanical.length, docName: f.name });
        for (const name of new Set(o.panels.map((r) => r[0]!))) tables.push({ kind: 'panel', title: `Panel ${name} (AI-read, every value verified)`, sheet: `p. ${o.page}`, page: o.page, rows: o.panels.filter((r) => r[0] === name).length, docName: f.name });
      }
      if (x.tables.length === 0 && viaAi.out.every((o) => !o.mechanical.length && !o.panels.length)) {
        notes.push(
          x.imageOnlyPages.length === x.pages
            ? `${f.name} is scanned (no text layer), so its schedules can't be read. Export the drawings to PDF from CAD, or upload the schedules as CSV or Excel.`
            : `No equipment or panel schedules found in ${f.name}.`,
        );
      }
      continue;
    }
    const rows = isXlsx(f) ? await readXlsxRows(f.data) : parseCsv(new TextDecoder().decode(f.data));
    try {
      mechanical.push(...canonicalMech(rows));
    } catch (e) {
      if (!(e instanceof InputFormatError)) throw e;
      try {
        panels.push(...canonicalPanels(rows));
      } catch {
        throw new InputFormatError(`${f.name} doesn't look like an equipment schedule (Tag, Volts, Phase, MCA, MOCP) or a panel schedule (Panel, System, Circuit, Description, Breaker, Poles).`);
      }
    }
  }

  let specText = '';
  for (const f of specs) {
    if (isPdf(f)) {
      const doc = await open(f.data);
      specText += `${specTextFrom(await pdfWords(doc), doc.numPages)}\n`;
    } else {
      specText += `${new TextDecoder().decode(f.data)}\n`;
    }
  }

  if (mechanical.length === 0) throw new InputFormatError((ai.off && ai.pages.length === 0 ? `${ai.off} ` : '') + (notes[0] ?? 'No mechanical equipment schedule found. Add the mechanical drawings or an equipment schedule file.'));
  if (panels.length === 0) throw new InputFormatError((ai.off && ai.pages.length === 0 ? `${ai.off} ` : '') + (notes[0] ?? 'No panel schedules found. Add the electrical drawings or a panel schedule file.'));
  return {
    set: {
      mechanical: [MECH_HEADER, ...mechanical],
      panels: [PANEL_HEADER, ...panels],
      specs: specText,
      noteClaims,
      undefinedParties,
      noteQuestions,
      provideDefinition,
      airflow,
      notedAirflow,
      ...(connections.length ? { connections: [CONN_HEADER, ...connections], connectionNotes } : {}),
      provenance,
    },
    pdfs,
    provenance,
    tables,
    notes,
    ms: performance.now() - t0,
    ai,
  };
}

export async function fileOf(file: File): Promise<InFile> {
  return { name: file.name, data: await file.arrayBuffer() };
}
