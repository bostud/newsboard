'use client';
// Рух графа на SVG: перетягування вершин і полотна, масштаб. Розкладку й малювання лишає компоненту.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { XY } from '@news/core/bubbles';

const clampZoom = (z: number) => Math.min(4, Math.max(0.5, z));

/** fitScale — масштаб, за якого граф уміщується; onDrag — почалося перетягування (сховати підказку) */
export function useGraphView({ fitScale, ready, onDrag }: { fitScale: number; ready: boolean; onDrag?: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  /** Вершини, які пересунули вручну */
  const [moved, setMoved] = useState<ReadonlyMap<string, XY>>(new Map());
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const scale = fitScale * view.zoom;

  // Ctrl/⌘ + коліщатко — масштаб; просте гортання лишається сторінці. React слухає wheel пасивно, тому слухач свій
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setView(v => ({ ...v, zoom: clampZoom(v.zoom * Math.exp(-e.deltaY / 300)) }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ready]);

  const drag = useRef<{ id: string | null; x: number; y: number; from: XY; far: boolean } | null>(null);
  /** Після перетягування браузер ще надсилає click: його слід пропустити */
  const dragged = useRef(false);
  /** node — вершина та її місце; null — рухаємо полотно (пальцем не рухаємо: ним гортають сторінку) */
  const start = (e: PointerEvent, node: { id: string; at: XY } | null) => {
    if (e.button !== 0 || (!node && e.pointerType !== 'mouse')) return;
    e.stopPropagation();
    drag.current = { id: node?.id ?? null, x: e.clientX, y: e.clientY, from: node?.at ?? { x: view.x, y: view.y }, far: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.far && Math.hypot(dx, dy) < 5) return;
    if (!d.far) { d.far = true; svg.current?.setPointerCapture(e.pointerId); onDrag?.(); }
    if (d.id) setMoved(m => new Map(m).set(d.id!, { x: d.from.x + dx / scale, y: d.from.y + dy / scale }));
    else setView(v => ({ ...v, x: d.from.x + dx, y: d.from.y + dy }));
  };
  const end = () => { dragged.current = !!drag.current?.far; drag.current = null; setTimeout(() => { dragged.current = false; }, 0); };

  return {
    svg, moved, view, scale, start,
    canvas: { onPointerDown: (e: PointerEvent) => start(e, null), onPointerMove: move, onPointerUp: end, onPointerCancel: end },
    /** Клік або Enter/пробіл, але не кінець перетягування */
    activate: (fn: () => void) => ({
      onClick: () => { if (!dragged.current) fn(); },
      onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } },
    }),
    touched: view.zoom !== 1 || view.x !== 0 || view.y !== 0 || moved.size > 0,
    zoomBy: (k: number) => setView(v => ({ ...v, zoom: clampZoom(v.zoom * k) })),
    reset: () => { setView({ zoom: 1, x: 0, y: 0 }); setMoved(new Map()); },
  };
}
export type GraphControls = ReturnType<typeof useGraphView>;
