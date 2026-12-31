'use client';
// Граф від вибраної персони: вона в центрі, з ким її згадано — рядками обабіч, тож підпис кожного ребра (теми, іменники,
// період) читається за будь-якої кількості зв’язків; на вузькому екрані — переліком під нею. Наведення на персону підсвічує тих, з ким її згадано в цих самих дописах.
import { useMemo, useState } from 'react';
import { useWidth } from '@/lib/hooks';
import { edgeText, fit, fmtLinkPeriod, linkKey, nameLines } from '@/lib/person-links';
import type { PersonGraph, PersonLink, PersonNode } from '@/lib/types';
import { PersonLinkTip, useLinkTip } from './PersonLinkTip';
import { PersonShape } from './PersonShape';

const ROW = 70, NAME_W = 160, BEND = 105, R = 13, CENTER_R = 26, TWO_SIDES = 900;
/** Вужче — перелік: персона, а під її іменем підпис ребра */
const LIST = 620, LIST_ROW = 88, LIST_X = 62, LIST_TOP = 92;

interface Spot {
  link: PersonLink;
  id: string;
  /** Вершина */
  x: number;
  y: number;
  /** Лінія від центра до вершини */
  path: string;
  anchor: 'start' | 'middle' | 'end';
  name: { x: number; y: number; width: number };
  /** Підпис ребра: x, ширина і рядки — головне, решта, період */
  text: { x: number; width: number; rows: [number, number, number]; anchor: 'start' | 'middle' };
}

/** Де стоять центр, вершини й підписи за цієї ширини */
function arrange(own: PersonLink[], center: string, width: number, thick: (l: PersonLink) => number) {
  const idOf = (l: PersonLink) => (l.a === center ? l.b : l.a);
  if (width < LIST) {
    const cx = 32, cy = 34, x = LIST_X, tx = x + R + 9;
    const spots = own.map((link, i): Spot => {
      const y = LIST_TOP + i * LIST_ROW;
      return {
        link, id: idOf(link), x, y, path: `M${cx},${cy} L${cx},${y - 14} Q${cx},${y} ${cx + 14},${y} L${x - R},${y}`, anchor: 'start',
        name: { x: R + 9, y: 4, width: width - tx - 6 }, text: { x: tx, width: width - tx - 6, rows: [y + 22, y + 37, y + 51], anchor: 'start' },
      };
    });
    return { cx, cy, spots, height: LIST_TOP + own.length * LIST_ROW - 14 };
  }
  const both = width >= TWO_SIDES;
  const rows = both ? Math.ceil(own.length / 2) : own.length;
  const height = Math.max(200, rows * ROW + 24), cx = both ? width / 2 : 64, cy = height / 2;
  const spots = own.map((link, i): Spot => {
    const dir = !both || i % 2 === 0 ? 1 : -1;
    const inColumn = both ? (dir > 0 ? Math.ceil(own.length / 2) : Math.floor(own.length / 2)) : own.length;
    const x = dir > 0 ? width - NAME_W : NAME_W, y = cy + ((both ? Math.floor(i / 2) : i) - (inColumn - 1) / 2) * ROW;
    const bend = cx + dir * BEND, end = x - dir * R, half = thick(link) / 2;
    return {
      link, id: idOf(link), x, y, path: `M${cx},${cy} C${cx + dir * BEND * 0.75},${cy} ${cx + dir * BEND * 0.35},${y} ${bend},${y} L${end},${y}`,
      anchor: dir > 0 ? 'start' : 'end', name: { x: dir * (R + 7), y: 4, width: NAME_W - R - 10 },
      text: { x: (bend + end) / 2, width: Math.abs(end - bend) - 14, rows: [y - half - 6, y + half + 13, y + half + 26], anchor: 'middle' },
    };
  });
  return { cx, cy, spots, height };
}

export function PersonStar({ graph, center, terms, picked, onPick, onPerson }: {
  graph: PersonGraph;
  center: string;
  /** Слова пошуку: теми, що їм відповідають, на ребрі перші */
  terms: string[][];
  picked: string | null;
  onPick: (l: PersonLink | null) => void;
  onPerson: (p: PersonNode) => void;
}) {
  const [box, boxWidth] = useWidth<HTMLDivElement>();
  const { tip, hide, handlers } = useLinkTip(box);
  const [hover, setHover] = useState<string | null>(null);
  const byId = useMemo(() => new Map(graph.persons.map(p => [p.id, p])), [graph]);
  const own = useMemo(() => graph.links.filter(l => l.a === center || l.b === center), [graph, center]);
  const others = useMemo(() => graph.links.filter(l => l.a !== center && l.b !== center), [graph, center]);

  const width = boxWidth, list = width < LIST;
  const max = Math.max(1, ...own.map(l => l.posts));
  const thick = (l: PersonLink) => 1.5 + 5.5 * (l.posts / max);
  const { cx, cy, spots, height } = arrange(own, center, width, thick);
  const lit = new Set(hover ? others.filter(l => l.a === hover || l.b === hover).flatMap(l => [l.a, l.b]) : []);
  const me = byId.get(center)!;
  const activate = (fn: () => void) => ({ onClick: fn, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } } });

  return (
    <div className="plinks" ref={box}>
      {boxWidth > 0 && (
        <svg width={width} height={height} role="group" aria-label={`Зв’язки: ${me.name}`}>
          {spots.map(({ link, id, path, text }) => {
            const on = picked === linkKey(link), t = edgeText(link.topics, terms);
            const [top, middle, bottom] = text.rows, left = text.anchor === 'middle' ? text.x - text.width / 2 : text.x;
            return (
              <g key={id} className={`plink ${on ? 'on' : ''} ${hover && hover !== id && !lit.has(id) ? 'dim' : ''}`} role="button" tabIndex={0} aria-pressed={on}
                aria-label={`${me.name} і ${byId.get(id)!.name}: ${t.title}; дописів: ${link.posts}`} {...activate(() => onPick(link))} {...handlers(link)}>
                <path d={path} className="plink-hit" />
                <rect x={left} y={top - 13} width={text.width} height={bottom - top + 18} fill="transparent" />
                <path d={path} className="plink-line" strokeWidth={thick(link)} />
                <text x={text.x} y={top} className="plink-title" textAnchor={text.anchor}>{fit(t.title, text.width, 12.5)}</text>
                <text x={text.x} y={middle} className="plink-sub" textAnchor={text.anchor}>{fit(t.rest || ' ', text.width, 11)}</text>
                <text x={text.x} y={bottom} className="plink-sub" textAnchor={text.anchor}>{fmtLinkPeriod(link.first, link.last)} · {link.posts} доп.</text>
              </g>
            );
          })}
          {spots.map(({ id, x, y, anchor, name }) => {
            const p = byId.get(id)!;
            const lines = list ? [fit(p.name, name.width, 13.5)] : nameLines(p.name, name.width, 13.5);
            return (
              <g key={id} className={`pnode ${hover && hover !== id ? (lit.has(id) ? 'lit' : 'dim') : ''}`} transform={`translate(${x},${y})`} role="button" tabIndex={0}
                aria-label={`Побудувати граф від: ${p.name}`} {...activate(() => { hide(); setHover(null); onPerson(p); })}
                onPointerEnter={e => e.pointerType === 'mouse' && setHover(id)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(id)} onBlur={() => setHover(null)}>
                <rect x={anchor === 'end' ? -R - 7 - name.width : -R - 4} y={list ? -R - 4 : -24} width={name.width + 2 * R + 11} height={list ? 2 * R + 6 : 48} fill="transparent" />
                <PersonShape kind={p.kind} r={R} />
                {lines.map((line, i) => (
                  <text key={i} x={name.x} y={name.y + (i - (lines.length - 1) / 2) * 15} className="pnode-name" textAnchor={anchor}>{line}</text>
                ))}
                <title>{p.name} — побудувати граф від цієї вершини</title>
              </g>
            );
          })}
          <g className="pnode center" transform={`translate(${cx},${cy})`}>
            <PersonShape kind={me.kind} r={CENTER_R} />
            <text y={5} className="pnode-count" textAnchor="middle">{me.posts}</text>
            <text x={list ? CENTER_R + 9 : 0} y={list ? 5 : CENTER_R + 17} className="pnode-name" textAnchor={list ? 'start' : 'middle'}>{me.name}</text>
            <title>{`${me.name} — дописів зі зв’язками: ${me.posts}`}</title>
          </g>
        </svg>
      )}
      <PersonLinkTip tip={tip} nameOf={id => byId.get(id)?.name ?? id} terms={terms} />
    </div>
  );
}
