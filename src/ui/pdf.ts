import type { Word } from '../core/pdfTables.ts';

/**
 * pdf.js (pdfjs-dist, pinned in package.json), bundled with the app and served from the same origin.
 * It is a separate chunk, loaded only when a PDF is opened.
 */

interface TextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}
interface Viewport {
  width: number;
  height: number;
  /** Maps PDF user space to the page as displayed, including any page rotation. */
  transform: number[];
}

/** Multiply two PDF transform matrices [a b c d e f]. */
function mul(m: number[], n: number[]): number[] {
  const [a, b, c, d, e, f] = m as [number, number, number, number, number, number];
  const [A, B, C, D, E, F] = n as [number, number, number, number, number, number];
  return [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f];
}
export interface RenderTask {
  promise: Promise<void>;
  cancel(): void;
}
export interface PdfPage {
  getViewport(o: { scale: number; offsetX?: number; offsetY?: number }): Viewport;
  getTextContent(): Promise<{ items: (TextItem | { type: string })[] }>;
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: Viewport }): RenderTask;
}
export interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
}
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(o: { data: ArrayBuffer }): { promise: Promise<PdfDoc> };
}

let lib: Promise<PdfJs> | null = null;
function pdfjs(): Promise<PdfJs> {
  lib ??= Promise.all([import('pdfjs-dist/build/pdf.min.mjs'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([m, worker]) => {
    const js = m as unknown as PdfJs;
    js.GlobalWorkerOptions.workerSrc = worker.default;
    return js;
  });
  lib.catch(() => {
    lib = null;
  });
  return lib;
}

export async function openPdf(data: ArrayBuffer): Promise<PdfDoc> {
  let m: PdfJs;
  try {
    m = await pdfjs();
  } catch {
    throw new Error("Couldn't load the PDF reader. Check your connection and try again.");
  }
  // pdf.js takes ownership of the buffer; keep the caller's copy usable for rendering later.
  return m.getDocument({ data: data.slice(0) }).promise;
}

/** Every upright word on every page, in PDF points from the top-left corner. */
export async function pdfWords(doc: PdfDoc): Promise<Word[]> {
  const words: Word[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    // Work in the page as displayed (y down), so sheets stored rotated read the right way up.
    const vp = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    for (const it of items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const [a, b, c, d, e, f] = mul(vp.transform, it.transform) as [number, number, number, number, number, number];
      if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0) continue; // text running up or down the sheet: not schedule rows
      const size = Math.abs(d) || it.height || 8;
      const top = f - size * 0.8;
      const bottom = f + size * 0.2;
      // Items can hold several words; spread them across the item's width by character count.
      const perChar = it.width / Math.max(1, it.str.length);
      let i = 0;
      for (const part of it.str.split(/(\s+)/)) {
        if (part.trim()) words.push({ text: part, x0: e + i * perChar, x1: e + (i + part.length) * perChar, top, bottom, page: p });
        i += part.length;
      }
    }
  }
  return words;
}

/** A rectangle of the page as displayed, in CSS pixels. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Most canvas pixels to draw at once: under iOS Safari's ~16.7-megapixel canvas limit. */
const MAX_PIXELS = 16e6;

/**
 * Draw one region of a page, at `scale` CSS pixels per PDF point, into `canvas`, and place the canvas over that
 * region. Drawing only what is near the screen keeps a 42-inch sheet sharp on a phone without a huge canvas.
 */
export function renderRegion(page: PdfPage, canvas: HTMLCanvasElement, scale: number, r: Region): RenderTask {
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (r.w * r.h)));
  const viewport = page.getViewport({ scale: scale * ratio, offsetX: -r.x * ratio, offsetY: -r.y * ratio });
  canvas.width = Math.floor(r.w * ratio);
  canvas.height = Math.floor(r.h * ratio);
  Object.assign(canvas.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  return page.render({ canvasContext: ctx, viewport });
}
