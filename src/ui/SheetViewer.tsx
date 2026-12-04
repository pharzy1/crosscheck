import { useEffect, useRef, useState } from 'react';
import type { Box } from '../core/pdfTables.ts';
import { renderRegion, type PdfDoc, type PdfPage, type Region, type RenderTask } from './pdf.ts';

/** Something to outline on the sheet: a whole row (context), a field of it, or a cell the finding cites (red box). */
export interface Mark {
  box: Box;
  kind: 'row' | 'field' | 'cited';
  label?: string;
}

export interface SheetView {
  /** The PDF, opened on first use (it may still be downloading). */
  doc: () => Promise<PdfDoc>;
  docName: string;
  sheet: string;
  page: number;
  /** What is being shown, e.g. "RFI-001 on M2.00: CU-D electrical data differs". */
  label: string;
  marks: Mark[];
}

/** Room around the cited cells, in PDF points, and the largest zoom (CSS px per point). */
const PAD = 10;
const MAX_SCALE = 2.2;
/** Schedule text is legible at about 1.4 CSS px per point; used when nothing narrower is cited. */
const READABLE = 1.4;

const union = (bs: Box[]): Box => ({
  page: bs[0]!.page,
  x0: Math.min(...bs.map((b) => b.x0)),
  x1: Math.max(...bs.map((b) => b.x1)),
  top: Math.min(...bs.map((b) => b.top)),
  bottom: Math.max(...bs.map((b) => b.bottom)),
});

/**
 * The drawing page a finding came from. Zooms and scrolls so every cited cell is on screen at once,
 * with a red box on each; rows the cells belong to are shaded for context.
 */
export function SheetViewer({ view, onClose }: { view: SheetView; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [scale, setScale] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const cited = view.marks.filter((m) => m.kind === 'cited');

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let stopped = false;
    const canvas = canvasRef.current;
    const el = scrollRef.current;
    const pageEl = pageRef.current;
    if (!canvas || !el || !pageEl) return;
    const targets = view.marks.filter((m) => m.kind === 'cited');
    const fit = union((targets.length ? targets : view.marks).map((m) => m.box));
    // Leave room beside the cells for their number badges (20 px each side) and above for a name label (18 px).
    const want = targets.length
      ? Math.min(MAX_SCALE, (el.clientWidth - 48) / (fit.x1 - fit.x0 + PAD * 2), (el.clientHeight - 26) / (fit.bottom - fit.top + PAD * 2))
      : READABLE;

    let page: PdfPage | null = null;
    let s = 0;
    let size = { w: 0, h: 0 };
    let drawn: Region | null = null;
    let task: RenderTask | null = null;
    let settled: Promise<unknown> = Promise.resolve();
    let timer = 0;

    // Draw the visible part of the page and one screen around it; pdf.js can't share a canvas between renders, so wait for the last to stop.
    const draw = () => {
      if (!page || stopped) return;
      const x = Math.max(0, el.scrollLeft - el.clientWidth);
      const y = Math.max(0, el.scrollTop - el.clientHeight);
      const r = { x, y, w: Math.min(size.w, el.scrollLeft + 2 * el.clientWidth) - x, h: Math.min(size.h, el.scrollTop + 2 * el.clientHeight) - y };
      task?.cancel();
      drawn = r;
      settled = settled.then(() => {
        if (stopped || drawn !== r || !page) return;
        task = renderRegion(page, canvas, s, r);
        return task.promise.then(
          () => !stopped && setScale(s),
          (e: unknown) => {
            if (!stopped && !(e instanceof Error && e.name === 'RenderingCancelledException')) setError(e instanceof Error ? e.message : String(e));
          },
        );
      });
    };
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const d = drawn;
        if (!d || el.scrollLeft < d.x || el.scrollTop < d.y || el.scrollLeft + el.clientWidth > d.x + d.w || el.scrollTop + el.clientHeight > d.y + d.h) draw();
      }, 120);
    };

    view
      .doc()
      .then((doc) => doc.getPage(view.page))
      .then(
        (p) => {
          if (stopped) return;
          page = p;
          const base = p.getViewport({ scale: 1 });
          s = Math.min(Math.max(0.15, want), 4400 / base.width);
          size = { w: base.width * s, h: base.height * s };
          pageEl.style.width = `${size.w}px`;
          pageEl.style.height = `${size.h}px`;
          el.scrollLeft = Math.max(0, ((fit.x0 + fit.x1) / 2) * s - el.clientWidth / 2);
          el.scrollTop = Math.max(0, ((fit.top + fit.bottom) / 2) * s - el.clientHeight / 2 + 9);
          setLoading(false);
          draw();
          el.addEventListener('scroll', onScroll, { passive: true });
        },
        (e: unknown) => {
          if (stopped) return;
          setLoading(false);
          setError(e instanceof Error ? e.message : String(e));
        },
      );
    return () => {
      stopped = true;
      task?.cancel();
      window.clearTimeout(timer);
      el.removeEventListener('scroll', onScroll);
    };
  }, [view]);

  const style = (b: Box, pad: number) =>
    scale === null ? undefined : { left: (b.x0 - pad) * scale, top: (b.top - pad) * scale, width: (b.x1 - b.x0 + pad * 2) * scale, height: (b.bottom - b.top + pad * 2) * scale };

  return (
    <div className="report-backdrop sheet-backdrop" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div className="sheet-viewer">
        <div className="sheet-head">
          <div>
            <p className="eyebrow">
              {view.docName} · sheet {view.sheet} · page {view.page}
            </p>
            <h2 id="sheet-title">{view.label}</h2>
          </div>
          <button type="button" className="btn" onClick={onClose} ref={closeRef}>
            Close
          </button>
        </div>
        {error && (
          <p className="banner banner-error" role="alert">
            {error}
          </p>
        )}
        <div className="sheet-scroll" ref={scrollRef}>
          {loading && !error && (
            <p className="sheet-loading" role="status">
              Opening the drawing…
            </p>
          )}
          <div className="sheet-page" ref={pageRef}>
            <canvas ref={canvasRef} aria-label={`Sheet ${view.sheet}, page ${view.page}`} />
            {scale !== null &&
              view.marks.map((m, i) => (
                <div key={i} className={m.kind === 'cited' ? 'hl hl-focus' : m.kind === 'row' ? 'hl hl-row' : 'hl hl-field'} style={style(m.box, m.kind === 'row' ? 2 : 1.5)}>
                  {m.kind === 'cited' && (
                    <span className={cited.length > 1 ? 'hl-label hl-label-num' : 'hl-label'} aria-hidden="true">
                      {cited.length > 1 ? cited.indexOf(m) + 1 : (m.label ?? '')}
                    </span>
                  )}
                </div>
              ))}
          </div>
        </div>
        {cited.length > 1 && (
          <ol className="sheet-cited" aria-label="Boxed on the sheet">
            {cited.map((m, i) => (
              <li key={i}>
                <span className="hl-num">{i + 1}</span> {m.label}
              </li>
            ))}
          </ol>
        )}
        <p className="hint">Red boxes are the values this finding rests on, as read from the sheet. Shaded rows are the schedule rows they belong to.</p>
      </div>
    </div>
  );
}
