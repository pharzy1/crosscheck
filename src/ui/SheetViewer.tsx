import { useEffect, useRef, useState } from 'react';
import type { Provenance } from '../core/pdfTables.ts';
import { renderPage, type PdfDoc } from './pdf.ts';

export interface SheetView {
  doc: PdfDoc;
  docName: string;
  prov: Provenance;
  /** What is being shown, e.g. "RTU-3 on the mechanical schedule". */
  label: string;
  /** Field names to outline strongly, e.g. ["MOCP"]. */
  focus: string[];
}

/** The drawing page a value came from, with its row and fields outlined. */
export function SheetViewer({ view, onClose }: { view: SheetView; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [scale, setScale] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { prov } = view;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const ctrl = new AbortController();
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Render large enough to read schedule text, then scroll the row into the middle.
    const width = Math.max(1400, (scrollRef.current?.clientWidth ?? 1000) * 1.4);
    renderPage(view.doc, prov.page, canvas, width, ctrl.signal).then(
      (s) => {
        if (ctrl.signal.aborted) return;
        setScale(s);
        const el = scrollRef.current;
        if (el) {
          el.scrollLeft = Math.max(0, ((prov.row.x0 + prov.row.x1) / 2) * s - el.clientWidth / 2);
          el.scrollTop = Math.max(0, ((prov.row.top + prov.row.bottom) / 2) * s - el.clientHeight / 2);
        }
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => ctrl.abort();
  }, [view.doc, prov]);

  const box = (b: Provenance['row'], pad: number) =>
    scale === null
      ? undefined
      : { left: (b.x0 - pad) * scale, top: (b.top - pad) * scale, width: (b.x1 - b.x0 + pad * 2) * scale, height: (b.bottom - b.top + pad * 2) * scale };

  return (
    <div className="report-backdrop" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div className="sheet-viewer">
        <div className="sheet-head">
          <div>
            <p className="eyebrow">
              {view.docName} · sheet {prov.sheet} · page {prov.page}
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
          <div className="sheet-page">
            <canvas ref={canvasRef} aria-label={`Sheet ${prov.sheet}, page ${prov.page}`} />
            {scale !== null && (
              <>
                <div className="hl hl-row" style={box(prov.row, 2)} />
                {Object.entries(prov.fields).map(([name, b]) => (
                  <div key={name} className={view.focus.includes(name) ? 'hl hl-focus' : 'hl hl-field'} style={box(b, 1.5)}>
                    {view.focus.includes(name) && <span className="hl-label">{name}</span>}
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
        <p className="hint">The outlined row is what Crosscheck read. Heavier outlines mark the values this finding rests on.</p>
      </div>
    </div>
  );
}
