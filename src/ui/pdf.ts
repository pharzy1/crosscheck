import type { Word } from '../core/pdfTables.ts';

/**
 * pdf.js, loaded on demand from a pinned CDN build so the app bundle stays
 * small and nothing loads until someone opens a PDF.
 */
const VERSION = '4.10.38';
const BASE = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${VERSION}/build`;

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
export interface PdfPage {
  getViewport(o: { scale: number }): Viewport;
  getTextContent(): Promise<{ items: (TextItem | { type: string })[] }>;
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: Viewport }): { promise: Promise<void>; cancel(): void };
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
  lib ??= (import(/* @vite-ignore */ `${BASE}/pdf.min.mjs`) as Promise<PdfJs>).then((m) => {
    m.GlobalWorkerOptions.workerSrc = `${BASE}/pdf.worker.min.mjs`;
    return m;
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

/**
 * Render a page large enough to read schedule text: about 1.4 CSS pixels per
 * PDF point, so 8-point schedule text is legible even on a 42-inch sheet.
 * Returns the scale from PDF points to CSS pixels. Abort with the signal to cancel.
 */
export async function renderPage(doc: PdfDoc, n: number, canvas: HTMLCanvasElement, minWidth: number, signal?: AbortSignal): Promise<number> {
  const page = await doc.getPage(n);
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const base = page.getViewport({ scale: 1 });
  const cssWidth = Math.min(4400, Math.max(minWidth, base.width * 1.4));
  const scale = cssWidth / base.width;
  // Keep the backing canvas under ~60 megapixels.
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(60e6 / (cssWidth * base.height * scale)));
  const viewport = page.getViewport({ scale: scale * ratio });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${(viewport.height / ratio).toFixed(0)}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  const task = page.render({ canvasContext: ctx, viewport });
  signal?.addEventListener('abort', () => task.cancel());
  await task.promise;
  return scale;
}
