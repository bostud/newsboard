'use client';
// Дерево зв’язків допису в 2D: x — час публікації, рядки — гілки дерева. Корінь — найраніший
// пов’язаний допис; кожен наступний приєднаний до найсхожішого ранішого. Колір лінії — тип реакції.
import { useEffect, useMemo, useRef, useState } from 'react';
import { treePath, type LinkTree, type LinkTreeNode } from '@news/core/tree';
import { fmtDateTime, useData } from '@/lib/data';
import { childrenMap, fmtDelta, pct, REACTION_COLORS, subtreeSizes, timeTicks, treeRows } from '@/lib/graph';
import { useBrokenIcons } from '@/lib/hooks';
import type { Post, ReactionType } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';

const PAD_L = 80, PAD_R = 100, AXIS_H = 34, ROW_H = 44, MIN_GAP = 30, BOTTOM = 14;
const COLORS = { center: '#4a8fe7', root: '#22c55e', path: '#ef4444', node: '#94a3b8', extra: '#94a3b8' };
const linkColor = (r: ReactionType | null) => (r ? REACTION_COLORS[r] : COLORS.node);

type Role = 'center' | 'root' | 'path' | 'other';
const ROLE_LABEL: Record<Role, string> = { center: '★ Обраний допис', root: '✦ Корінь (найраніший)', path: 'Шлях до обраного', other: 'Пов’язаний допис' };

export function PostTree({ tree, centerId, showExtra, onRecenter, onSpread }: {
  tree: LinkTree;
  centerId: string;
  showExtra: boolean;
  /** Перебудувати граф навколо іншого допису */
  onRecenter: (id: string) => void;
  onSpread?: (id: string) => void;
}) {
  const [focusId, setFocusId] = useState<string>(centerId);
  useEffect(() => setFocusId(centerId), [centerId]);
  const flat = useMemo(() => tree.nodes.map(n => ({ id: n.post.id, parent: n.parent })), [tree]);
  const path = useMemo(() => treePath(flat, centerId), [flat, centerId]);
  const roleOf = (id: string): Role => (id === centerId ? 'center' : id === tree.rootId ? 'root' : path.includes(id) ? 'path' : 'other');
  const focus = tree.nodes.find(n => n.post.id === focusId) ?? tree.nodes.find(n => n.post.id === centerId)!;

  return (
    <>
      <Summary tree={tree} centerId={centerId} path={path} />
      <Legend />
      <Chart tree={tree} centerId={centerId} path={path} roleOf={roleOf} showExtra={showExtra} focusId={focus.post.id} onFocus={setFocusId} />
      <Details tree={tree} node={focus} centerId={centerId} role={roleOf(focus.post.id)} onRecenter={onRecenter} onSpread={onSpread} />
      <Table tree={tree} centerId={centerId} roleOf={roleOf} focusId={focus.post.id} onFocus={setFocusId} />
    </>
  );
}

function Summary({ tree, centerId, path }: { tree: LinkTree; centerId: string; path: string[] }) {
  const { byId } = useData();
  const root = tree.nodes[0].post;
  const last = tree.nodes[tree.nodes.length - 1].post;
  const providers = new Set(tree.nodes.map(n => n.post.providerId)).size;
  const name = (p: Post) => byId[p.providerId]?.name ?? p.providerId;
  if (tree.nodes.length === 1) return <p className="spread-summary">За обраний період і джерела в допису немає зв’язків зі схожістю від порогу.</p>;
  return (
    <p className="spread-summary">
      <b>Корінь:</b> {name(root)}, {fmtDateTime(root.publishedAt)}.{' '}
      {root.id === centerId ? 'Обраний допис — найраніший серед пов’язаних. ' : <>Обраний допис — {path.length - 1}-й крок від кореня. </>}
      Усього {tree.nodes.length} дописів на {providers} {providers === 1 ? 'ресурсі' : 'ресурсах'}
      {last.id !== root.id && <> за {fmtDelta(Date.parse(last.publishedAt) - Date.parse(root.publishedAt)).replace(/^\+/, '')}</>}
      {tree.extra.length > 0 && <>; ще {tree.extra.length} зв’язків поза деревом</>}.
    </p>
  );
}

function Legend() {
  const { meta } = useData();
  return (
    <div className="row wrap small link-legend">
      <span><b style={{ color: COLORS.center }}>●</b> обраний</span>
      <span><b style={{ color: COLORS.root }}>●</b> корінь</span>
      <span><b style={{ color: COLORS.path }}>●</b> шлях до обраного</span>
      {(Object.keys(REACTION_COLORS) as ReactionType[]).map(t => (
        <span key={t}><i style={{ background: REACTION_COLORS[t] }} /> {meta.reactions[t] ?? t}</span>
      ))}
      <span><i className="dash" /> пунктир — зв’язок із пізнішим або поза деревом</span>
    </div>
  );
}

function useWidth(min: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(min, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return { ref, width };
}

function Chart({ tree, centerId, path, roleOf, showExtra, focusId, onFocus }: {
  tree: LinkTree; centerId: string; path: string[]; roleOf: (id: string) => Role; showExtra: boolean;
  focusId: string; onFocus: (id: string) => void;
}) {
  const { byId } = useData();
  const { ref, width: boxWidth } = useWidth(480);
  const icons = useBrokenIcons();

  const layout = useMemo(() => {
    const ids = tree.nodes.map(n => n.post.id);
    const kidsOf = childrenMap(tree.nodes, n => n.post.id);
    const size = subtreeSizes(ids, kidsOf);
    const byId = new Map(tree.nodes.map(n => [n.post.id, n]));
    const onPath = new Set(path);
    // перша дитина (що продовжує рядок) — на шляху до обраного, далі — більші гілки, далі — раніші
    const ordered = (id: string) => [...kidsOf(id)].sort((a, b) => Number(onPath.has(b)) - Number(onPath.has(a))
      || size.get(b)! - size.get(a)! || byId.get(a)!.post.publishedAt.localeCompare(byId.get(b)!.post.publishedAt));
    const { rows, count } = treeRows([tree.rootId], ordered);

    const times = tree.nodes.map(n => Date.parse(n.post.publishedAt));
    const t0 = Math.min(...times), t1 = Math.max(...times);
    const span = Math.max(t1 - t0, 60_000);
    const inner = Math.max(boxWidth - PAD_L - PAD_R, 200);
    const xOf = (t: number) => PAD_L + ((t - t0) / span) * inner;
    // у рядку вузли не накладаються: близькі за часом трохи розсуваємо праворуч
    const pos = new Map<string, { x: number; y: number }>();
    const lastX = new Map<number, number>();
    for (const n of tree.nodes) {
      const row = rows.get(n.post.id) ?? 0;
      const x = Math.max(xOf(Date.parse(n.post.publishedAt)), (lastX.get(row) ?? -Infinity) + MIN_GAP);
      lastX.set(row, x);
      pos.set(n.post.id, { x, y: AXIS_H + row * ROW_H + ROW_H / 2 });
    }
    const width = Math.max(boxWidth, Math.max(...[...pos.values()].map(p => p.x)) + PAD_R);
    return { pos, xOf, t0, t1, width, height: AXIS_H + count * ROW_H + BOTTOM };
  }, [tree, path, boxWidth]);

  const { pos, xOf, t0, t1, width, height } = layout;
  const { ticks, fmt } = timeTicks(t0, t1);
  const nodeById = new Map(tree.nodes.map(n => [n.post.id, n]));
  const name = (pid: string) => byId[pid]?.name ?? pid;
  const centerX = pos.get(centerId)?.x;
  const radius = (id: string) => (id === centerId ? 13 : id === tree.rootId ? 12 : 10);
  const strokeOf = (id: string) => ({ center: COLORS.center, root: COLORS.root, path: COLORS.path, other: COLORS.node }[roleOf(id)]);

  // підписані вузли: обраний, корінь, вузол у фокусі; якщо підпис зачепив би сусідній у рядку — під вузлом
  const labeled = [centerId, tree.rootId, focusId].filter((id, i, a) => a.indexOf(id) === i && pos.has(id))
    .sort((a, b) => pos.get(a)!.x - pos.get(b)!.x);
  const below = new Set<string>();
  labeled.forEach((id, i) => {
    const prev = labeled.slice(0, i).reverse().find(o => pos.get(o)!.y === pos.get(id)!.y && !below.has(o));
    if (prev && pos.get(id)!.x - pos.get(prev)!.x < 130) below.add(id);
  });

  const edges = tree.nodes.filter(n => n.parent && pos.has(n.parent));
  // спершу звичайні, зверху — шлях до обраного
  edges.sort((a, b) => Number(path.includes(a.post.id)) - Number(path.includes(b.post.id)));

  return (
    <div className="tree-chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label="Дерево зв’язків допису в часі">
        <defs>
          <clipPath id="tree-ico" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5" /></clipPath>
        </defs>
        {ticks.map(t => (
          <g key={t}>
            <line x1={xOf(t)} x2={xOf(t)} y1={AXIS_H - 6} y2={height} className="tick" />
            <text x={xOf(t)} y={AXIS_H - 12} textAnchor="middle" className="tick-label">{fmt(t)}</text>
          </g>
        ))}
        {centerX !== undefined && <line x1={centerX} x2={centerX} y1={AXIS_H - 4} y2={height} className="center-line" />}

        {showExtra && tree.extra.map(l => {
          const a = pos.get(l.source), b = pos.get(l.target);
          if (!a || !b) return null;
          const bend = Math.min(40, 10 + Math.abs(b.x - a.x) / 8);
          return (
            <path key={`x:${l.source}>${l.target}`} d={`M${a.x},${a.y} Q${(a.x + b.x) / 2},${Math.min(a.y, b.y) - bend} ${b.x},${b.y}`}
              className="edge-extra" stroke={COLORS.extra}>
              <title>{`Поза деревом: ${pct(l.score)} · ${name(nodeById.get(l.source)!.post.providerId)} → ${name(nodeById.get(l.target)!.post.providerId)}`}</title>
            </path>
          );
        })}

        {edges.map(n => {
          const a = pos.get(n.parent!)!, b = pos.get(n.post.id)!;
          const onPath = path.includes(n.post.id);
          const color = linkColor(n.reaction);
          // лінія від батька: вниз до рядка дитини, далі праворуч (у тому самому рядку — пряма)
          const d = a.y === b.y || Math.abs(b.x - a.x) < 8
            ? `M${a.x},${a.y} L${b.x},${b.y}`
            : `M${a.x},${a.y} V${b.y - 8} Q${a.x},${b.y} ${a.x + Math.sign(b.x - a.x) * 8},${b.y} H${b.x}`;
          const parent = nodeById.get(n.parent!)!.post;
          return (
            <g key={`${n.parent}>${n.post.id}`}>
              {onPath && <path d={d} className="edge-halo" />}
              <path d={d} stroke={color} strokeWidth={1 + n.score * 3} fill="none" opacity={onPath ? 1 : 0.7}
                strokeDasharray={n.back ? '5 4' : undefined}>
                <title>{`${pct(n.score)} · ${name(parent.providerId)} → ${name(n.post.providerId)} · ${fmtDelta(Date.parse(n.post.publishedAt) - Date.parse(parent.publishedAt))}`}</title>
              </path>
              {onPath && (
                <text x={(Math.max(a.x, b.x) + Math.min(a.x, b.x)) / 2 + (a.y === b.y ? 0 : 14)} y={b.y - 6} textAnchor="middle" className="edge-label" fill={color}>
                  {pct(n.score)}
                </text>
              )}
            </g>
          );
        })}

        {tree.nodes.map(n => {
          const p = pos.get(n.post.id)!;
          const r = radius(n.post.id);
          const prov = byId[n.post.providerId];
          const id = n.post.id;
          return (
            <g key={id} className={`node ${id === focusId ? 'focus' : ''}`} transform={`translate(${p.x},${p.y})`} tabIndex={0}
              onClick={() => onFocus(id)} onKeyDown={e => e.key === 'Enter' && onFocus(id)}>
              {id === focusId && <circle r={r + 5} className="focus-ring" />}
              <circle r={r} className="node-bg" stroke={strokeOf(id)} strokeWidth={roleOf(id) === 'other' ? 1.5 : 3} />
              <text className="node-letter" textAnchor="middle" dy="0.35em">{(prov?.name ?? '?').slice(0, 1)}</text>
              {prov && !icons.isBroken(prov.id) && (
                <image href={prov.icon} x={-r + 3} y={-r + 3} width={2 * r - 6} height={2 * r - 6} clipPath="url(#tree-ico)" onError={() => icons.markBroken(prov.id)} />
              )}
              {labeled.includes(id) && (
                <text y={below.has(id) ? r + 14 : -r - 5} textAnchor="middle" className="node-label">
                  {id === centerId ? '★ ' : id === tree.rootId ? '✦ ' : ''}{[...name(n.post.providerId)].slice(0, 18).join('')}
                </text>
              )}
              <title>{`${name(n.post.providerId)} · ${fmtDateTime(n.post.publishedAt)}\n${n.post.title}`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Details({ tree, node, centerId, role, onRecenter, onSpread }: {
  tree: LinkTree; node: LinkTreeNode; centerId: string; role: Role; onRecenter: (id: string) => void; onSpread?: (id: string) => void;
}) {
  const { byId, meta } = useData();
  const byPost = new Map(tree.nodes.map(n => [n.post.id, n]));
  const center = byPost.get(centerId)!.post;
  const parent = node.parent ? byPost.get(node.parent)!.post : null;
  const children = tree.nodes.filter(n => n.parent === node.post.id);
  const name = (p: Post) => byId[p.providerId]?.name ?? p.providerId;
  return (
    <div className="mp-item spread-details">
      <div className="post-head small">
        <span className={`badge role-${role === 'center' ? 'selected' : role === 'path' ? 'chain' : role}`}>{ROLE_LABEL[role]}</span>
        <ProviderIcon provider={byId[node.post.providerId]} size={18} />
        <span className="src">{name(node.post)}</span>
        <time dateTime={node.post.publishedAt}>{fmtDateTime(node.post.publishedAt)}</time>
        {node.post.id !== centerId && <span className="muted">{fmtDelta(Date.parse(node.post.publishedAt) - Date.parse(center.publishedAt))} від обраного · крок {node.depth}</span>}
      </div>
      <a className="mp-title" href={node.post.url} target="_blank" rel="noopener noreferrer">{node.post.title}</a>
      {parent && (
        <div className="small">
          <span className="muted">{node.back ? 'Пов’язаний із пізнішим:' : 'Приєднаний до:'}</span> <b>{name(parent)}</b>{' '}
          <span className="muted">
            {fmtDateTime(parent.publishedAt)} · схожість {pct(node.score)}{node.reaction && <> · {meta.reactions[node.reaction] ?? node.reaction}</>}
          </span>
        </div>
      )}
      {children.length > 0 && <div className="small muted">Від нього в дереві: {children.length} {children.length === 1 ? 'допис' : children.length < 5 ? 'дописи' : 'дописів'}</div>}
      <div className="mp-actions small">
        {node.post.id !== centerId && <button className="btn detach" onClick={() => onRecenter(node.post.id)}>Будувати граф від цього допису</button>}
        {onSpread && <button className="link" onClick={() => onSpread(node.post.id)}>Поширення →</button>}
        <a href={node.post.url} target="_blank" rel="noopener noreferrer">Оригінал допису ↗</a>
      </div>
    </div>
  );
}

function Table({ tree, centerId, roleOf, focusId, onFocus }: {
  tree: LinkTree; centerId: string; roleOf: (id: string) => Role; focusId: string; onFocus: (id: string) => void;
}) {
  const { byId, meta } = useData();
  const byPost = new Map(tree.nodes.map(n => [n.post.id, n]));
  const t0 = Date.parse(byPost.get(centerId)!.post.publishedAt);
  const name = (pid: string) => byId[pid]?.name ?? pid;
  const cls: Record<Role, string> = { center: 'selected', root: 'root', path: 'chain', other: 'other' };
  return (
    <details className="tree-table">
      <summary className="muted small">Усі дописи дерева в порядку публікації ({tree.nodes.length})</summary>
      <table className="table spread-table small">
        <thead><tr><th>Час</th><th>Ресурс</th><th>Допис</th><th>Від кого</th><th>Схожість</th><th>Реакція</th></tr></thead>
        <tbody>
          {tree.nodes.map(n => {
            const parent = n.parent ? byPost.get(n.parent)!.post : null;
            return (
              <tr key={n.post.id} className={`role-${cls[roleOf(n.post.id)]} ${n.post.id === focusId ? 'focus' : ''}`} onClick={() => onFocus(n.post.id)}>
                <td>{fmtDateTime(n.post.publishedAt)}<div className="muted">{n.post.id === centerId ? 'обраний' : fmtDelta(Date.parse(n.post.publishedAt) - t0)}</div></td>
                <td>{name(n.post.providerId)}</td>
                <td><a href={n.post.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>{n.post.title}</a></td>
                <td>{parent ? name(parent.providerId) : '—'}</td>
                <td>{parent ? pct(n.score) : '—'}</td>
                <td>{n.reaction ? meta.reactions[n.reaction] ?? n.reaction : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
