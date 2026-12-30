'use client';
// Усі зв’язки персон вибірки: силова розкладка. Вершини перетягуються, граф рухається й масштабується;
// підписи ребер — від найсильніших, доки є вільне місце, решта — у підказці.
import { useMemo, useRef, useState } from 'react';
import type { XY } from '@news/core/bubbles';
import { forceLayout } from '@news/core/force';
import { useGraphView } from '@/lib/graph-view';
import { useWidth } from '@/lib/hooks';
import { edgeText, fit, linkKey, textWidth } from '@/lib/person-links';
import type { PersonGraph, PersonLink, PersonNode } from '@/lib/types';
import { GraphZoom } from './GraphZoom';
import { PersonLinkTip, useLinkTip } from './PersonLinkTip';
import { PersonShape } from './PersonShape';

const PAD = 30, NAME = 12, LABEL = 11, LABEL_W = 150, MAX_H = 760, MIN_H = 320;
const radius = (posts: number) => Math.min(32, 8 + Math.sqrt(posts) * 2);

interface Rect { x: number; y: number; w: number; h: number }
const overlaps = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;

/** Місця підписів ребер: сильніші першими, без накладання на вершини, їхні імена й інші підписи */
function placeLabels(graph: PersonGraph, at: ReadonlyMap<string, XY>, terms: string[][]) {
  const taken: Rect[] = graph.persons.flatMap(p => {
    const { x, y } = at.get(p.id)!, r = radius(p.posts);
    return [{ x, y, w: 2 * r + 4, h: 2 * r + 4 }, { x, y: y + r + 10, w: textWidth(p.name, NAME) + 4, h: 16 }];
  });
  const out = new Map<string, { x: number; y: number; text: string }>();
  for (const l of graph.links) {
    const a = at.get(l.a)!, b = at.get(l.b)!;
    const text = fit(edgeText(l.topics, terms).short, LABEL_W, LABEL);
    for (const t of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      const box = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: textWidth(text, LABEL) + 8, h: 15 };
      if (taken.some(o => overlaps(o, box))) continue;
      taken.push(box);
      out.set(linkKey(l), { x: box.x, y: box.y, text });
      break;
    }
  }
  return out;
}

export function PersonLinksGraph({ graph, terms, picked, onPick, onPerson }: {
  graph: PersonGraph;
  terms: string[][];
  picked: string | null;
  onPick: (l: PersonLink | null) => void;
  onPerson: (p: PersonNode) => void;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const { tip, hide, handlers } = useLinkTip(box);
  const [hover, setHover] = useState<string | null>(null);
  const last = useRef<ReadonlyMap<string, XY>>(new Map());

  const layout = useMemo(() => {
    const max = Math.max(1, ...graph.links.map(l => l.posts));
    const at = forceLayout(
      graph.persons.map(p => ({ id: p.id, r: radius(p.posts), labelWidth: textWidth(p.name, NAME) })),
      graph.links, { prev: last.current });
    last.current = at;
    const boxes = graph.persons.map(p => { const { x, y } = at.get(p.id)!, r = radius(p.posts), w = Math.max(r, textWidth(p.name, NAME) / 2); return [x - w, x + w, y - r, y + r + 20]; });
    const [x0, x1, y0, y1] = [Math.min(...boxes.map(b => b[0])), Math.max(...boxes.map(b => b[1])), Math.min(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))];
    return { at, max, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + 2 * PAD, h: y1 - y0 + 2 * PAD };
  }, [graph]);
  const fitScale = Math.min(1.15, width / layout.w, MAX_H / layout.h);
  const height = Math.max(MIN_H, layout.h * fitScale);
  const g = useGraphView({ fitScale, ready: width > 0, onDrag: hide });
  const { moved, view, scale, activate } = g;
  const at = useMemo(() => (moved.size ? new Map([...layout.at].map(([id, p]) => [id, moved.get(id) ?? p])) : layout.at), [layout, moved]);
  const labels = useMemo(() => placeLabels(graph, at, terms), [graph, at, terms]);

  /** Ребро під вказівником: підсвічується й тоді, коли наведено на його підпис */
  const [over, setOver] = useState<string | null>(null);
  const edgeHandlers = (l: PersonLink, key: string) => ({
    ...handlers(l),
    onPointerEnter: () => setOver(key),
    onPointerLeave: () => { setOver(null); hide(); },
  });

  const byId = useMemo(() => new Map(graph.persons.map(p => [p.id, p])), [graph]);
  const near = useMemo(() => new Set(hover ? graph.links.filter(l => l.a === hover || l.b === hover).flatMap(l => [l.a, l.b]) : []), [graph, hover]);

  return (
    <div className="plinks" ref={box}>
      {width > 0 && (
        <svg ref={g.svg} width={width} height={height} role="group" aria-label="Граф зв’язків персон" className="pan" {...g.canvas}>
          <g transform={`translate(${width / 2 + view.x},${height / 2 + view.y}) scale(${scale}) translate(${-layout.cx},${-layout.cy})`}>
            {graph.links.map(l => {
              const a = at.get(l.a)!, b = at.get(l.b)!, key = linkKey(l);
              const off = hover !== null && l.a !== hover && l.b !== hover;
              return (
                <g key={key} className={`plink ${picked === key ? 'on' : ''} ${off ? 'dim' : ''} ${over === key ? 'hot' : ''}`} {...activate(() => onPick(l))} {...edgeHandlers(l, key)}>
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="plink-hit" />
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="plink-line" strokeWidth={1.2 + 6 * (l.posts / layout.max)} />
                </g>
              );
            })}
            {/* підписи — над усіма ребрами: інакше сусіднє ребро перехоплювало б клік */}
            {graph.links.map(l => {
              const key = linkKey(l), label = labels.get(key);
              if (!label) return null;
              const off = hover !== null && l.a !== hover && l.b !== hover;
              return (
                <g key={key} className={`plink ${off ? 'dim' : ''}`} role="button" tabIndex={0} aria-pressed={picked === key}
                  aria-label={`${byId.get(l.a)!.name} і ${byId.get(l.b)!.name}: ${edgeText(l.topics, terms).title}; дописів: ${l.posts}`} {...activate(() => onPick(l))} {...edgeHandlers(l, key)}>
                  <rect x={label.x - textWidth(label.text, LABEL) / 2 - 6} y={label.y - 11} width={textWidth(label.text, LABEL) + 12} height={22} fill="transparent" />
                  <text x={label.x} y={label.y + 4} className="plink-label" textAnchor="middle">{label.text}</text>
                </g>
              );
            })}
            {graph.persons.map(p => {
              const { x, y } = at.get(p.id)!, r = radius(p.posts);
              return (
                <g key={p.id} className={`pnode drag ${hover && !near.has(p.id) && p.id !== hover ? 'dim' : ''}`} transform={`translate(${x},${y})`} role="button" tabIndex={0}
                  aria-label={`Побудувати граф від: ${p.name}; дописів: ${p.posts}, зв’язків: ${p.links}`}
                  {...activate(() => { hide(); onPerson(p); })} onPointerDown={e => g.start(e, { id: p.id, at: { x, y } })}
                  onPointerEnter={() => setHover(p.id)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(p.id)} onBlur={() => setHover(null)}>
                  <circle r={Math.max(r, 14)} fill="transparent" />
                  <PersonShape kind={p.kind} r={r} />
                  {r >= 13 && <text y={4} className="pnode-count" textAnchor="middle">{p.posts}</text>}
                  <text y={r + 14} className="pnode-name" textAnchor="middle">{p.name}</text>
                  <title>{`${p.name}: дописів ${p.posts}, зв’язків ${p.links}. Клік — граф від цієї вершини`}</title>
                </g>
              );
            })}
          </g>
        </svg>
      )}
      <GraphZoom view={g} />
      <PersonLinkTip tip={tip} nameOf={id => byId.get(id)?.name ?? id} terms={terms} />
    </div>
  );
}
