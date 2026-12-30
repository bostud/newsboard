'use client';
// Описи зв’язків: між двома персонами — одне ребро, а на ньому перелік усіх причин, через які їх згадували разом.
// Ключове слово нічого не ховає: ребра, в описі яких воно є, та їхні вершини підсвічено, решту приглушено.
import { useEffect, useMemo, useRef, useState, type FocusEvent, type PointerEvent } from 'react';
import type { XY } from '@news/core/bubbles';
import { forceLayout } from '@news/core/force';
import { useGraphView } from '@/lib/graph-view';
import { useWidth } from '@/lib/hooks';
import { linkKey, textWidth } from '@/lib/person-links';
import { CARD, reasonCard } from '@/lib/reason-card';
import type { PersonGraph, PersonLink, PersonNode } from '@/lib/types';
import { GraphZoom } from './GraphZoom';
import { PersonShape } from './PersonShape';

const PAD = 24, NAME = 12.5;
/** Дрібніше опис не прочитати: ширший граф гортається вбік */
const MIN_SCALE = 0.8;
const radius = (posts: number) => Math.min(28, 10 + Math.sqrt(posts) * 1.6);

export function PersonReasonsGraph({ graph, center, terms, picked, onPick, onPerson }: {
  graph: PersonGraph;
  /** Персона, від якої побудовано граф */
  center: string | null;
  terms: string[][];
  picked: string | null;
  onPick: (l: PersonLink) => void;
  onPerson: (p: PersonNode) => void;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const last = useRef<ReadonlyMap<string, XY>>(new Map());
  const byId = useMemo(() => new Map(graph.persons.map(p => [p.id, p])), [graph]);

  const layout = useMemo(() => {
    if (!width) return null;
    const cards = new Map(graph.links.map(l => [linkKey(l), reasonCard(l, byId.get(l.a)!, byId.get(l.b)!, terms)]));
    // опис — теж вершина розкладки, посередині між своїми персонами: тоді описи не накладаються
    const area = graph.persons.length * 130 * 80 + [...cards.values()].reduce((s, c) => s + (c.w + 46) * (c.h + 46), 0);
    const at = forceLayout(
      [...graph.persons.map(p => ({ id: p.id, r: radius(p.posts), labelWidth: textWidth(p.name, NAME) })), ...[...cards].map(([id, c]) => ({ id, r: 0, labelWidth: 0, box: { w: c.w, h: c.h } }))],
      graph.links.flatMap(l => { const key = linkKey(l), c = cards.get(key)!, length = 16 + (c.w + c.h) / 4; return [{ a: l.a, b: key, length }, { a: key, b: l.b, length }]; }),
      { prev: last.current, aspect: Math.min(2.4, Math.max(0.5, width ** 2 / (area * 1.7))) });
    last.current = at;
    const sides = [
      ...graph.persons.map(p => { const { x, y } = at.get(p.id)!, r = radius(p.posts), w = Math.max(r, textWidth(p.name, NAME) / 2); return [x - w, x + w, y - r, y + r + 20]; }),
      ...[...cards].map(([id, c]) => { const { x, y } = at.get(id)!; return [x - c.w / 2, x + c.w / 2, y - c.h / 2, y + c.h / 2]; }),
    ];
    const [x0, x1, y0, y1] = [Math.min(...sides.map(s => s[0])), Math.max(...sides.map(s => s[1])), Math.min(...sides.map(s => s[2])), Math.max(...sides.map(s => s[3]))];
    return { at, cards, max: Math.max(1, ...graph.links.map(l => l.posts)), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + 2 * PAD, h: y1 - y0 + 2 * PAD };
  }, [graph, byId, terms, width]);

  const fitScale = layout ? Math.min(1, Math.max(MIN_SCALE, width / layout.w)) : 1;
  const g = useGraphView({ fitScale, ready: layout !== null });
  const full = layout ? Math.max(width, layout.w * fitScale) : 0;
  // ширший за вікно граф відкриваємо посередині
  useEffect(() => { const el = box.current; if (el && full > width) el.scrollLeft = (full - width) / 2; }, [box, full, width]);

  const at = useMemo(() => {
    if (!layout || !g.moved.size) return layout?.at ?? new Map<string, XY>();
    const out = new Map(layout.at);
    for (const [id, p] of g.moved) if (out.has(id)) out.set(id, p);
    // опис, якого не чіпали, лишається посередині між персонами
    const shift = (id: string) => { const a = layout.at.get(id)!, b = out.get(id)!; return { x: b.x - a.x, y: b.y - a.y }; };
    for (const l of graph.links) {
      const key = linkKey(l);
      if (g.moved.has(key)) continue;
      const own = layout.at.get(key)!, a = shift(l.a), b = shift(l.b);
      out.set(key, { x: own.x + (a.x + b.x) / 2, y: own.y + (a.y + b.y) / 2 });
    }
    return out;
  }, [layout, g.moved, graph]);

  /** Вершина або ребро (linkKey) під вказівником */
  const [hover, setHover] = useState<string | null>(null);
  const marked = graph.links.filter(l => l.marked);
  // наведення важливіше за пошук: показуємо зв’язки саме цієї персони чи це одне ребро
  const active = hover ? graph.links.filter(l => l.a === hover || l.b === hover || linkKey(l) === hover) : marked;
  const lit = new Set(active.flatMap(l => [l.a, l.b, linkKey(l)]));
  const dim = (id: string) => (active.length > 0 && !lit.has(id) ? 'dim' : '');
  // дотик і клік наведенням не є: інакше решта графа лишалася б приглушеною
  const over = (id: string) => ({
    onPointerEnter: (e: PointerEvent) => { if (e.pointerType === 'mouse') setHover(id); },
    onPointerLeave: () => setHover(null),
    onFocus: (e: FocusEvent) => { if (e.currentTarget.matches(':focus-visible')) setHover(id); },
    onBlur: () => setHover(null),
  });

  return (
    <div className="plinks-wrap">
      <div className="plinks" ref={box}>
        {layout && (
          <svg ref={g.svg} width={full} height={layout.h * fitScale} role="group" aria-label="Граф з описами зв’язків персон" className="pan wide" {...g.canvas}>
            <g transform={`translate(${full / 2 + g.view.x},${layout.h * fitScale / 2 + g.view.y}) scale(${g.scale}) translate(${-layout.cx},${-layout.cy})`}>
              {graph.links.map(l => {
                const key = linkKey(l), a = at.get(l.a)!, c = at.get(key)!, b = at.get(l.b)!, d = `M${a.x},${a.y} L${c.x},${c.y} L${b.x},${b.y}`;
                return (
                  <g key={key} className={`plink ${l.marked ? 'found' : ''} ${picked === key ? 'on' : ''} ${hover === key ? 'hot' : ''} ${dim(key)}`} {...g.activate(() => onPick(l))} {...over(key)}>
                    <path d={d} className="plink-hit" />
                    <path d={d} className="plink-line" strokeWidth={1.4 + 5 * (l.posts / layout.max)} />
                  </g>
                );
              })}
              {graph.links.map(l => {
                const key = linkKey(l), { x, y } = at.get(key)!, c = layout.cards.get(key)!;
                return (
                  <g key={key} className={`pcard ${l.marked ? 'found' : ''} ${picked === key ? 'on' : ''} ${dim(key)}`} transform={`translate(${x - c.w / 2},${y - c.h / 2})`} role="button" tabIndex={0} aria-pressed={picked === key}
                    aria-label={`${byId.get(l.a)!.name} і ${byId.get(l.b)!.name}, ${c.head}: ${l.topics.map(t => t.name).join(', ') || 'спільна згадка'}`}
                    {...g.activate(() => onPick(l))} {...over(key)} onPointerDown={e => { if (e.pointerType === 'mouse') g.start(e, { id: key, at: { x, y } }); }}>
                    <rect className="pcard-box" width={c.w} height={c.h} rx={8} />
                    <text x={CARD.pad} y={CARD.pad + 9} className="pcard-pair">{c.pair}</text>
                    <text x={CARD.pad} y={CARD.pad + 9 + CARD.line} className="pcard-head">{c.head}</text>
                    {c.lines.map((line, i) => line.map(w => (
                      <g key={`${i}|${w.x}`} transform={`translate(${CARD.pad + w.x},${CARD.pad + 9 + (i + 2) * CARD.line})`}>
                        {w.hit && <rect className="pcard-mark" x={-3} y={-11} width={w.w + 6} height={15} rx={4} />}
                        <text className={`pcard-${w.style}`}>{w.text}</text>
                      </g>
                    )))}
                    {c.hidden > 0 && <text x={CARD.pad} y={CARD.pad + 9 + (c.lines.length + 2) * CARD.line} className="pcard-more">ще {c.hidden} — детальніше</text>}
                  </g>
                );
              })}
              {graph.persons.map(p => {
                const pos = at.get(p.id)!, r = radius(p.posts);
                const found = marked.some(l => l.a === p.id || l.b === p.id);
                return (
                  <g key={p.id} className={`pnode drag ${p.id === center ? 'center' : ''} ${found ? 'lit' : ''} ${p.id === hover ? '' : dim(p.id)}`} transform={`translate(${pos.x},${pos.y})`} role="button" tabIndex={0}
                    aria-label={`Побудувати граф від: ${p.name}; дописів: ${p.posts}, зв’язків: ${p.links}`}
                    {...g.activate(() => { setHover(null); onPerson(p); })} {...over(p.id)} onPointerDown={e => g.start(e, { id: p.id, at: pos })}>
                    <circle r={Math.max(r, 14)} fill="transparent" />
                    <PersonShape kind={p.kind} r={r} />
                    <text y={4} className="pnode-count" textAnchor="middle">{p.posts}</text>
                    <text y={r + 15} className="pnode-name" textAnchor="middle">{p.name}</text>
                    <title>{`${p.name}: дописів ${p.posts}, зв’язків ${p.links}. Клік — граф від цієї вершини`}</title>
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </div>
      <GraphZoom view={g} />
    </div>
  );
}
