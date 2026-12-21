'use client';
// Близькість джерел у 2D: дерево найближчих пар (максимальне кістякове дерево). Товщина лінії —
// близькість (частка дописів пари, що мають споріднений допис в іншому джерелі). Решта пар — пунктиром.
import { useEffect, useMemo, useRef, useState } from 'react';
import { providerTree, type ProviderAffinity, type ProviderPair } from '@news/core/tree';
import { useData } from '@/lib/data';
import { childrenMap, fmtMinutes, pct, treeRows } from '@/lib/graph';
import { useBrokenIcons } from '@/lib/hooks';
import { ProviderIcon } from './ProviderIcon';

const PAD_L = 70, PAD_R = 90, PAD_T = 30, COL_W = 210, ROW_H = 70, R = 15, TOP_PAIRS = 10;
const ACCENT = '#4a8fe7';

export function ProviderTree({ affinity, providers, showExtra }: { affinity: ProviderAffinity; providers: string[]; showExtra: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [rootId, setRootId] = useState<string | null>(null);
  useEffect(() => { if (selected && !providers.includes(selected)) setSelected(null); }, [providers, selected]);
  const tree = useMemo(() => providerTree(providers, affinity.pairs, rootId), [providers, affinity, rootId]);
  const noPosts = providers.filter(id => !affinity.posts[id]);
  const isolated = tree.isolated.filter(id => affinity.posts[id]);

  return (
    <>
      <p className="muted small">
        Вузол — джерело, лінія дерева — найближче для нього джерело серед уже приєднаних (максимальне кістякове дерево).
        Близькість — частка дописів обох джерел за період, що мають споріднений допис в іншому; товща лінія — ближчі.
        Пунктир — решта пар. Клік по джерелу — з ким воно найближче і хто публікує раніше.
      </p>
      {tree.nodes.length === 0
        ? <p className="muted">За обраний період між цими джерелами немає споріднених дописів.</p>
        : <Chart affinity={affinity} tree={tree} selected={selected} onSelect={setSelected} showExtra={showExtra} />}
      {(isolated.length > 0 || noPosts.length > 0) && <Leftovers isolated={isolated} noPosts={noPosts} />}
      {selected
        ? <ProviderDetails id={selected} affinity={affinity} isRoot={tree.roots[0] === selected} onRoot={() => setRootId(selected)} onReset={() => setRootId(null)} rootSet={rootId !== null} onClose={() => setSelected(null)} onSelect={setSelected} />
        : <TopPairs pairs={affinity.pairs} onSelect={setSelected} />}
    </>
  );
}

function Chart({ affinity, tree, selected, onSelect, showExtra }: {
  affinity: ProviderAffinity; tree: ReturnType<typeof providerTree>; selected: string | null; onSelect: (id: string | null) => void; showExtra: boolean;
}) {
  const { byId } = useData();
  const box = useRef<HTMLDivElement>(null);
  const icons = useBrokenIcons();
  const [boxWidth, setBoxWidth] = useState(900);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBoxWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(() => {
    const kidsOf = childrenMap(tree.nodes, n => n.id);
    const closeness = new Map(tree.nodes.map(n => [n.id, n.pair?.closeness ?? 1]));
    const ordered = (id: string) => [...kidsOf(id)].sort((a, b) => closeness.get(b)! - closeness.get(a)! || a.localeCompare(b));
    const { rows, count } = treeRows(tree.roots, ordered);
    const pos = new Map(tree.nodes.map(n => [n.id, { x: PAD_L + n.depth * COL_W, y: PAD_T + rows.get(n.id)! * ROW_H + ROW_H / 2 }]));
    const depth = Math.max(...tree.nodes.map(n => n.depth));
    return { pos, width: Math.max(boxWidth, PAD_L + depth * COL_W + PAD_R), height: PAD_T + count * ROW_H };
  }, [tree, boxWidth]);

  const { pos, width, height } = layout;
  const all = [...tree.nodes.flatMap(n => (n.pair ? [n.pair] : [])), ...tree.extra];
  const max = Math.max(...all.map(p => p.closeness), 0.01);
  const touches = (p: ProviderPair) => !!selected && (p.a === selected || p.b === selected);
  const name = (id: string) => byId[id]?.name ?? id;
  const curve = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const mx = (a.x + b.x) / 2;
    return a.x === b.x
      ? `M${a.x},${a.y} Q${a.x + Math.min(80, 20 + Math.abs(b.y - a.y) / 3)},${(a.y + b.y) / 2} ${b.x},${b.y}`
      : `M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`;
  };
  const tip = (p: ProviderPair) => `${name(p.a)} ↔ ${name(p.b)}: близькість ${pct(p.closeness)}, ${p.links} пар дописів, сер. схожість ${pct(p.score)}`;

  return (
    <div className="tree-chart" ref={box} onClick={e => e.target === e.currentTarget.querySelector('svg') && onSelect(null)}>
      <svg width={width} height={height} role="img" aria-label="Дерево близькості джерел">
        <defs>
          <clipPath id="prov-ico" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5" /></clipPath>
        </defs>
        {tree.extra.filter(p => showExtra || touches(p)).map(p => {
          const a = pos.get(p.a), b = pos.get(p.b);
          if (!a || !b) return null;
          return (
            <path key={`x:${p.a}|${p.b}`} d={curve(a, b)} className="edge-extra" stroke={touches(p) ? ACCENT : '#94a3b8'}
              strokeWidth={0.8 + 3 * (p.closeness / max)} opacity={touches(p) ? 0.9 : 0.45}>
              <title>{tip(p)}</title>
            </path>
          );
        })}
        {tree.nodes.filter(n => n.parent && n.pair).map(n => {
          const a = pos.get(n.parent!)!, b = pos.get(n.id)!;
          const p = n.pair!;
          const dim = selected && !touches(p);
          return (
            <g key={`${n.parent}>${n.id}`} opacity={dim ? 0.35 : 1}>
              <path d={curve(a, b)} stroke={ACCENT} strokeWidth={1.5 + 8 * (p.closeness / max)} fill="none" strokeLinecap="round" opacity={0.85}>
                <title>{tip(p)}</title>
              </path>
              <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 7} textAnchor="middle" className="edge-label" fill={ACCENT}>{pct(p.closeness)}</text>
            </g>
          );
        })}
        {tree.nodes.map(n => {
          const p = pos.get(n.id)!;
          const prov = byId[n.id];
          const on = n.id === selected;
          return (
            <g key={n.id} className={`node ${on ? 'focus' : ''}`} transform={`translate(${p.x},${p.y})`} tabIndex={0}
              onClick={e => { e.stopPropagation(); onSelect(on ? null : n.id); }} onKeyDown={e => e.key === 'Enter' && onSelect(on ? null : n.id)}>
              {on && <circle r={R + 5} className="focus-ring" />}
              <circle r={R} className="node-bg" stroke={n.parent ? '#94a3b8' : '#22c55e'} strokeWidth={n.parent ? 1.5 : 3} />
              <text className="node-letter" textAnchor="middle" dy="0.35em">{name(n.id).slice(0, 1)}</text>
              {prov && !icons.isBroken(prov.id) && (
                <image href={prov.icon} x={-R + 3} y={-R + 3} width={2 * R - 6} height={2 * R - 6} clipPath="url(#prov-ico)" onError={() => icons.markBroken(prov.id)} />
              )}
              <text y={-R - 6} textAnchor="middle" className="node-label">{[...name(n.id)].slice(0, 22).join('')}</text>
              <text y={R + 14} textAnchor="middle" className="node-sub">{affinity.posts[n.id] ?? 0} доп.</text>
              <title>{`${name(n.id)}: ${affinity.posts[n.id] ?? 0} дописів за період`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Leftovers({ isolated, noPosts }: { isolated: string[]; noPosts: string[] }) {
  const { byId } = useData();
  const list = (ids: string[]) => ids.map(id => (
    <span key={id} className="prov-chip"><ProviderIcon provider={byId[id]} size={16} /> {byId[id]?.name ?? id}</span>
  ));
  return (
    <div className="small tree-leftovers">
      {isolated.length > 0 && <div><span className="muted">Без спільних історій з іншими:</span> {list(isolated)}</div>}
      {noPosts.length > 0 && <div><span className="muted">Без дописів за період:</span> {list(noPosts)}</div>}
    </div>
  );
}

/** Хто з пари публікує раніше: «A — першим у 7 з 10» */
function firstText(p: ProviderPair, name: (id: string) => string) {
  const [lead, n] = p.aFirst * 2 >= p.links ? [p.a, p.aFirst] : [p.b, p.links - p.aFirst];
  return `${name(lead)} першим у ${n} з ${p.links}`;
}

function PairRow({ p, other, onSelect }: { p: ProviderPair; other: string; onSelect: (id: string) => void }) {
  const { byId } = useData();
  const name = (id: string) => byId[id]?.name ?? id;
  return (
    <li className="pair-row">
      <button className="link pair-name" onClick={() => onSelect(other)}>
        <ProviderIcon provider={byId[other]} size={18} /> {name(other)}
      </button>
      <span className="pair-bar" title={`Близькість ${pct(p.closeness)}`}><i style={{ width: pct(p.closeness) }} /></span>
      <b>{pct(p.closeness)}</b>
      <span className="muted">
        {p.links} пар · схожість {pct(p.score)} · {firstText(p, name)} · відставання ~{fmtMinutes(p.lagMinutes)}
      </span>
    </li>
  );
}

function ProviderDetails({ id, affinity, isRoot, rootSet, onRoot, onReset, onClose, onSelect }: {
  id: string; affinity: ProviderAffinity; isRoot: boolean; rootSet: boolean; onRoot: () => void; onReset: () => void; onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const { byId } = useData();
  const pairs = affinity.pairs.filter(p => p.a === id || p.b === id).sort((x, y) => y.closeness - x.closeness);
  return (
    <div className="mp-item spread-details">
      <div className="row between">
        <div className="post-head">
          <ProviderIcon provider={byId[id]} size={22} />
          <b>{byId[id]?.name ?? id}</b>
          <span className="muted small">{affinity.posts[id] ?? 0} дописів за період</span>
        </div>
        <button className="btn" onClick={onClose} aria-label="Закрити">✕</button>
      </div>
      {pairs.length === 0 ? <p className="muted small">Немає спільних історій з іншими обраними джерелами за період.</p> : (
        <ol className="pair-list small">
          {pairs.map(p => <PairRow key={`${p.a}|${p.b}`} p={p} other={p.a === id ? p.b : p.a} onSelect={onSelect} />)}
        </ol>
      )}
      <div className="mp-actions small">
        {!isRoot && <button className="btn detach" onClick={onRoot}>Будувати дерево від цього джерела</button>}
        {rootSet && <button className="link" onClick={onReset}>Корінь за замовчуванням</button>}
      </div>
    </div>
  );
}

function TopPairs({ pairs, onSelect }: { pairs: ProviderPair[]; onSelect: (id: string) => void }) {
  const { byId } = useData();
  const top = [...pairs].sort((x, y) => y.closeness - x.closeness).slice(0, TOP_PAIRS);
  if (!top.length) return null;
  const name = (id: string) => byId[id]?.name ?? id;
  return (
    <div className="mp-item spread-details">
      <b>Найближчі пари за період</b>
      <ol className="pair-list small">
        {top.map(p => (
          <li key={`${p.a}|${p.b}`} className="pair-row">
            <span className="pair-name">
              <button className="link" onClick={() => onSelect(p.a)}>{name(p.a)}</button> ↔ <button className="link" onClick={() => onSelect(p.b)}>{name(p.b)}</button>
            </span>
            <span className="pair-bar"><i style={{ width: pct(p.closeness) }} /></span>
            <b>{pct(p.closeness)}</b>
            <span className="muted">{p.links} пар · схожість {pct(p.score)} · {firstText(p, name)} · відставання ~{fmtMinutes(p.lagMinutes)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
