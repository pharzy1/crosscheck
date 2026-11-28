import type { BidSet } from '../core/analyze.ts';
import { InputFormatError, parseCsv } from '../core/csv.ts';
import { extractSchedules, MECH_HEADER, PANEL_HEADER, specTextFrom, type FoundTable, type Provenance } from '../core/pdfTables.ts';
import { parseMechanicalSchedule, parsePanelSchedules } from '../core/schedules.ts';
import { readXlsxRows } from '../core/xlsx.ts';
import { openPdf, pdfWords, type PdfDoc } from './pdf.ts';

export interface InFile {
  name: string;
  data: ArrayBuffer;
}

export interface PdfSource {
  name: string;
  doc: PdfDoc;
}

export interface ReadResult {
  set: BidSet;
  pdfs: PdfSource[];
  /** Where each schedule row came from, keyed "eq:TAG" / "ckt:PANEL:CIRCUIT", with the index of its PDF. */
  provenance: Record<string, Provenance & { doc: number }>;
  tables: (FoundTable & { docName: string })[];
  notes: string[];
  ms: number;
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
export async function readDocuments(drawings: InFile[], specs: InFile[]): Promise<ReadResult> {
  const t0 = performance.now();
  const mechanical: string[][] = [];
  const panels: string[][] = [];
  const pdfs: PdfSource[] = [];
  const provenance: ReadResult['provenance'] = {};
  const tables: ReadResult['tables'] = [];
  const notes: string[] = [];

  for (const f of drawings) {
    if (isPdf(f)) {
      const doc = await openPdf(f.data);
      const x = extractSchedules(await pdfWords(doc), doc.numPages);
      const index = pdfs.push({ name: f.name, doc }) - 1;
      mechanical.push(...x.mechanical.slice(1));
      panels.push(...x.panels.slice(1));
      for (const [k, p] of Object.entries(x.provenance)) provenance[k] = { ...p, doc: index };
      tables.push(...x.tables.map((t) => ({ ...t, docName: f.name })));
      if (x.tables.length === 0) {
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
      const doc = await openPdf(f.data);
      specText += `${specTextFrom(await pdfWords(doc), doc.numPages)}\n`;
    } else {
      specText += `${new TextDecoder().decode(f.data)}\n`;
    }
  }

  if (mechanical.length === 0) throw new InputFormatError(notes[0] ?? 'No mechanical equipment schedule found. Add the mechanical drawings or an equipment schedule file.');
  if (panels.length === 0) throw new InputFormatError(notes[0] ?? 'No panel schedules found. Add the electrical drawings or a panel schedule file.');
  return {
    set: { mechanical: [MECH_HEADER, ...mechanical], panels: [PANEL_HEADER, ...panels], specs: specText },
    pdfs,
    provenance,
    tables,
    notes,
    ms: performance.now() - t0,
  };
}

export async function fileOf(file: File): Promise<InFile> {
  return { name: file.name, data: await file.arrayBuffer() };
}
