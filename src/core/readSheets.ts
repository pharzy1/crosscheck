import type { BidSet } from './analyze.ts';
import { findSheetText, readDrawingNotes } from './drawingNotes.ts';
import { CONN_HEADER, extractAirflow, extractConnections, extractSchedules, type Extraction, type Word } from './pdfTables.ts';
import { panelMarks } from './threeDocs.ts';
import type { SheetText } from './types.ts';

/**
 * Everything Crosscheck reads from one drawing PDF's words, as a bid set:
 * schedules, drawing notes, airflow, the electrical connection schedule and
 * the notes that explain it. The app and the tests both use this, so they
 * read the same things the same way.
 */
export function readSheets(words: Word[], pageCount: number): { set: BidSet; schedules: Extraction; connectionTables: ReturnType<typeof extractConnections>['tables'] } {
  const x = extractSchedules(words, pageCount);
  const notes = readDrawingNotes(words, pageCount);
  const conn = extractConnections(words, pageCount);
  const pages = conn.tables.map((t) => t.page);
  const allPages = Array.from({ length: pageCount }, (_, i) => i + 1);
  const wh = conn.headers.Wire;
  const connectionNotes = pages.length
    ? {
        disconnects: findSheetText(words, pages, /\d\)\s*DISCONNECTS\s+ARE\s+SHOWN\s+AS\s+FRAME\s+RATING\s*\/\s*FUSE\s+SIZE\./),
        conductors: findSheetText(words, pages, /[A-Z]\.\s*CONDUCTOR\s+SIZES\s+BASED\s+ON[^]*$/),
        wireHeader: wh ? ({ text: wh.text, box: wh.box, sheet: wh.sheet, where: `${wh.sheet} connection schedule column header` } satisfies SheetText) : undefined,
        circuitMarks: panelMarks(words, x.provenance),
        reuse: findSheetText(words, allPages, /\d\.\s*UTILIZE\s+EXISTING\s+BRANCH\s+CIRCUITS?[^.]*\./).map((q) => ({ ...q, where: `${q.where} flag note` })),
      }
    : undefined;
  return {
    set: {
      mechanical: x.mechanical,
      panels: x.panels,
      specs: '',
      noteClaims: notes.claims,
      undefinedParties: notes.undefinedParties,
      noteQuestions: notes.questions,
      provideDefinition: notes.provide,
      airflow: extractAirflow(words, pageCount),
      notedAirflow: notes.notedAirflow,
      ...(conn.rows.length > 1 ? { connections: [CONN_HEADER, ...conn.rows.slice(1)], connectionNotes } : {}),
      provenance: { ...x.provenance, ...conn.provenance },
    },
    schedules: x,
    connectionTables: conn.tables,
  };
}
