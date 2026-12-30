import type { GraphControls } from '@/lib/graph-view';

export const GraphZoom = ({ view: { zoomBy, touched, reset } }: { view: GraphControls }) => (
  <div className="plinks-zoom">
    <button className="btn icon" onClick={() => zoomBy(1.3)} aria-label="Наблизити">+</button>
    <button className="btn icon" onClick={() => zoomBy(1 / 1.3)} aria-label="Віддалити">−</button>
    {touched && <button className="btn icon" onClick={reset}>Скинути вигляд</button>}
  </div>
);
