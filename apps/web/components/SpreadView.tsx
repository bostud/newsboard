'use client';
// Вкладка «Поширення»: як історія рухалась новинними ресурсами. Від оригіналу до обраного допису
// і далі — дописи, що поширились від нього, у порядку часу публікації; лінія — від якого допису
// (найсхожішого ранішого) прийшла історія, з відсотком схожості.
import { useEffect, useMemo, useRef, useState } from 'react';
import { STORY_MIN_SCORE } from '@news/core/origin';
import { chainTo, spreadFrom, type SpreadNode } from '@news/core/spread';
import { api } from '@/lib/api';
import { clientConfig } from '@/lib/config';
import { fmtDateTime, useData } from '@/lib/data';
import { connectionsUrl, fmtDelta, newestFirst } from '@/lib/graph';
import { usePref } from '@/lib/hooks';
import { loadSpread, type Spread } from '@/lib/origin';
import type { Post } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';

/** Пороги схожості, від яких допис вважається поширенням тієї самої історії */
const SCORES = [0.3, 0.4, 0.5, 0.6] as const;
const PICK_LIMIT = 80;
/** id в одному запиті розмірів (сервер приймає до 100) */
const SIZES_CHUNK = 40;

const COLORS = { root: '#22c55e', chain: '#ef4444', after: '#f59e0b', other: '#94a3b8', selected: '#4a8fe7' };
type Role = 'root' | 'chain' | 'selected' | 'after' | 'other';

export default function SpreadView({ posts, postId, onPick, onGraph }: {
  /** Стрічка дашборда — з неї обирають допис */
  posts: Post[];
  postId: string | null;
  onPick: (id: string) => void;
  /** Граф зв’язків допису (у дашборді); без нього — посилання на окрему сторінку */
  onGraph?: (id: string) => void;
}) {
  const [score, setScore] = usePref<number>('spread.minScore', STORY_MIN_SCORE, SCORES);
  const [showAll, setShowAll] = useState(true);
  const [data, setData] = useState<Spread | null>(null);
  const [error, setError] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);

  // Дерево оновлюється з інтервалом панелі «Як це поширюється»: історія продовжує поширюватись
  useEffect(() => {
    if (!postId) return;
    let alive = true;
    const load = () => loadSpread(postId, score)
      .then(d => { if (alive) { setData(d); setError(false); } })
      .catch(() => alive && setError(true));
    setData(d => (d && d.selectedId === postId ? d : null));
    setFocusId(postId);
    load();
    const t = setInterval(load, clientConfig.relatedRefreshMs);
    return () => { alive = false; clearInterval(t); };
  }, [postId, score]);

  const ready = data && data.selectedId === postId ? data : null;
  const chain = useMemo(() => (ready ? chainTo(ready.nodes, ready.selectedId) : []), [ready]);
  const after = useMemo(() => (ready ? spreadFrom(ready.nodes, ready.selectedId) : new Set<string>()), [ready]);
  const roleOf = (id: string): Role => {
    if (!ready) return 'other';
    if (id === ready.selectedId) return 'selected';
    if (id === ready.rootId) return 'root';
    if (chain.includes(id)) return 'chain';
    return after.has(id) ? 'after' : 'other';
  };
  const visible = useMemo(
    () => (ready ? ready.nodes.filter(n => showAll || n.post.id === ready.rootId || chain.includes(n.post.id) || after.has(n.post.id)) : []),
    [ready, showAll, chain, after],
  );

  return (
    <div className="spread">
      <PostPicker posts={posts} postId={postId} onPick={onPick} score={score} />
      <div className="spread-main">
        {!postId && <p className="muted">Оберіть допис ліворуч, щоб побачити, як його історія поширювалась ресурсами: від оригіналу до обраного допису і далі.</p>}
        {postId && (
          <div className="toolbar row wrap">
            <label title="Допис вважається поширенням тієї самої історії, якщо схожий на раніший щонайменше настільки">Мін. схожість:{' '}
              <select value={score} onChange={e => setScore(Number(e.target.value))}>
                {SCORES.map(v => <option key={v} value={v}>{Math.round(v * 100)}%</option>)}
              </select>
            </label>
            <label><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} /> усі гілки поширення</label>
          </div>
        )}
        {postId && error && <p className="err">Не вдалося побудувати поширення.</p>}
        {postId && !ready && !error && <p className="muted">Шукаю оригінал і будую поширення…</p>}
        {ready && (
          <>
            <Summary spread={ready} chain={chain} after={after} visible={visible} />
            <Legend />
            <SpreadChart nodes={visible} roleOf={roleOf} focusId={focusId} onFocus={setFocusId} />
            {focusId && ready.nodes.some(n => n.post.id === focusId) && (
              <NodeDetails spread={ready} id={focusId} role={roleOf(focusId)} onPick={onPick} onGraph={onGraph} />
            )}
            <SpreadTable spread={ready} nodes={visible} roleOf={roleOf} focusId={focusId} onFocus={setFocusId} />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Розміри поширення для дописів стрічки: пачками, з оновленням разом з деревом. Відомі розміри
 * лишаються, поки не прийдуть нові, тож лейбли не блимають.
 */
function useSpreadSizes(ids: string[], score: number) {
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const key = ids.join(',');
  useEffect(() => { setSizes({}); }, [score]);
  useEffect(() => {
    if (!ids.length) return;
    let alive = true;
    const load = () => {
      for (let i = 0; i < ids.length; i += SIZES_CHUNK) {
        api.spreadSizes(ids.slice(i, i + SIZES_CHUNK), score)
          .then(d => alive && setSizes(cur => ({ ...cur, ...d.sizes })))
          .catch(() => {});
      }
    };
    load();
    const t = setInterval(load, clientConfig.relatedRefreshMs);
    return () => { alive = false; clearInterval(t); };
  }, [key, score]); // eslint-disable-line react-hooks/exhaustive-deps
  return sizes;
}

function SizeLabel({ n }: { n: number | undefined }) {
  if (n === undefined) return <span className="spread-count wait" aria-hidden>…</span>;
  return (
    <span className={`spread-count ${n > 1 ? 'on' : ''}`}
      title={n > 1 ? `У поширенні ${n} дописів: від оригіналу до останнього` : 'Поширення немає: лише цей допис'}>
      {n > 1 ? `↗ ${n}` : '1'}
    </span>
  );
}

function PostPicker({ posts, postId, onPick, score }: { posts: Post[]; postId: string | null; onPick: (id: string) => void; score: number }) {
  const { byId } = useData();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return [...posts].sort(newestFirst).filter(p => !needle || p.title.toLowerCase().includes(needle)).slice(0, PICK_LIMIT);
  }, [posts, q]);
  const sizes = useSpreadSizes(useMemo(() => list.map(p => p.id), [list]), score);
  return (
    <aside className="spread-pick" aria-label="Оберіть допис">
      <input type="search" placeholder="Пошук у заголовках…" value={q} onChange={e => setQ(e.target.value)} />
      <ol className="mp-list">
        {list.map(p => (
          <li key={p.id} className={`mp-item ${p.id === postId ? 'on' : ''}`} tabIndex={0}
            onClick={() => onPick(p.id)} onKeyDown={e => e.key === 'Enter' && onPick(p.id)}>
            <div className="post-head small">
              <ProviderIcon provider={byId[p.providerId]} size={16} />
              <span className="src">{byId[p.providerId]?.name ?? p.providerId}</span>
              <time dateTime={p.publishedAt}>{fmtDateTime(p.publishedAt)}</time>
              <SizeLabel n={sizes[p.id]} />
            </div>
            <span className="mp-title">{p.title}</span>
          </li>
        ))}
        {list.length === 0 && <li className="muted small">Нічого не знайдено</li>}
      </ol>
    </aside>
  );
}

function Summary({ spread, chain, after, visible }: { spread: Spread; chain: string[]; after: Set<string>; visible: SpreadNode[] }) {
  const { byId } = useData();
  const root = spread.nodes[0]?.post;
  if (!root) return null;
  const name = (p: Post) => byId[p.providerId]?.name ?? p.providerId;
  const resources = new Set(visible.map(n => n.post.providerId)).size;
  const last = visible[visible.length - 1]?.post;
  const isRoot = spread.rootId === spread.selectedId;
  return (
    <p className="spread-summary">
      <b>Оригінал:</b> {name(root)}, {fmtDateTime(root.publishedAt)}.{' '}
      {isRoot ? 'Обраний допис і є оригіналом. ' : <>Обраний допис — {chain.length - 1}-й крок поширення. </>}
      {after.size > 0 ? <>Після нього — {after.size} {after.size === 1 ? 'допис' : after.size < 5 ? 'дописи' : 'дописів'}. </> : 'Далі від нього історія поки не поширилась. '}
      Усього {visible.length} дописів на {resources} {resources === 1 ? 'ресурсі' : 'ресурсах'}
      {last && last.id !== root.id && <> за {fmtDelta(Date.parse(last.publishedAt) - Date.parse(root.publishedAt)).replace(/^\+/, '')}</>}.
    </p>
  );
}

function Legend() {
  return (
    <div className="row wrap small link-legend">
      <span><i style={{ background: COLORS.root }} /> оригінал</span>
      <span><i style={{ background: COLORS.chain }} /> шлях до обраного</span>
      <span><i style={{ background: COLORS.selected }} /> обраний допис</span>
      <span><i style={{ background: COLORS.after }} /> поширилось від обраного</span>
      <span><i style={{ background: COLORS.other }} /> інші гілки</span>
    </div>
  );
}

// ---------- Часова шкала: x — час публікації, рядок — ресурс ----------

const LABEL_W = 150, PAD = 28, LANE_H = 46, AXIS_H = 30, MIN_GAP = 18;
const STEPS_MIN = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880];

function SpreadChart({ nodes, roleOf, focusId, onFocus }: {
  nodes: SpreadNode[]; roleOf: (id: string) => Role; focusId: string | null; onFocus: (id: string) => void;
}) {
  const { byId } = useData();
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(480, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(() => {
    const lanes: string[] = [];
    for (const n of nodes) if (!lanes.includes(n.post.providerId)) lanes.push(n.post.providerId);
    const times = nodes.map(n => Date.parse(n.post.publishedAt));
    const t0 = Math.min(...times), t1 = Math.max(...times);
    const span = Math.max(t1 - t0, 60_000);
    const inner = width - LABEL_W - 2 * PAD;
    const xOf = (t: number) => LABEL_W + PAD + ((t - t0) / span) * inner;
    // у межах рядка вузли не накладаються: близькі за часом трохи розсуваємо
    const pos = new Map<string, { x: number; y: number }>();
    const lastX = new Map<string, number>();
    for (const n of nodes) {
      const lane = lanes.indexOf(n.post.providerId);
      let x = xOf(Date.parse(n.post.publishedAt));
      const prev = lastX.get(n.post.providerId);
      if (prev !== undefined && x - prev < MIN_GAP) x = prev + MIN_GAP;
      lastX.set(n.post.providerId, x);
      pos.set(n.post.id, { x, y: AXIS_H + lane * LANE_H + LANE_H / 2 });
    }
    const stepMin = STEPS_MIN.find(m => (span / 60_000) / m <= 7) ?? STEPS_MIN[STEPS_MIN.length - 1];
    const step = stepMin * 60_000;
    const ticks: number[] = [];
    for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks.push(t);
    if (ticks.length === 0) ticks.push(t0);
    return { lanes, pos, ticks, xOf, height: AXIS_H + lanes.length * LANE_H + 8, multiDay: new Date(t0).toDateString() !== new Date(t1).toDateString() };
  }, [nodes, width]);

  const { lanes, pos, ticks, xOf, height, multiDay } = layout;
  const byPost = new Map(nodes.map(n => [n.post.id, n]));
  const fmtTick = (t: number) => new Date(t).toLocaleString('uk-UA', multiDay ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
  const order: Role[] = ['other', 'after', 'chain', 'root', 'selected'];
  const edges = nodes.filter(n => n.parent && pos.has(n.parent)).sort((a, b) => order.indexOf(roleOf(a.post.id)) - order.indexOf(roleOf(b.post.id)));

  return (
    <div className="spread-chart" ref={wrap}>
      <svg width={width} height={height} role="img" aria-label="Поширення новини ресурсами в часі">
        {lanes.map((pid, i) => (
          <g key={pid}>
            <rect x={0} y={AXIS_H + i * LANE_H} width={width} height={LANE_H} className={i % 2 ? 'lane odd' : 'lane'} />
            <text x={8} y={AXIS_H + i * LANE_H + LANE_H / 2 + 4} className="lane-label">
              {[...(byId[pid]?.name ?? pid)].slice(0, 20).join('')}
            </text>
          </g>
        ))}
        {ticks.map(t => (
          <g key={t}>
            <line x1={xOf(t)} x2={xOf(t)} y1={AXIS_H - 6} y2={height} className="tick" />
            <text x={xOf(t)} y={AXIS_H - 10} textAnchor="middle" className="tick-label">{fmtTick(t)}</text>
          </g>
        ))}
        {edges.map(n => {
          const a = pos.get(n.parent!)!, b = pos.get(n.post.id)!;
          const role = roleOf(n.post.id);
          const strong = role === 'chain' || role === 'selected' || role === 'after';
          const color = role === 'selected' || role === 'chain' ? COLORS.chain : role === 'after' ? COLORS.after : COLORS.other;
          const mx = (a.x + b.x) / 2;
          const d = a.y === b.y
            ? `M${a.x},${a.y} Q${mx},${a.y - Math.min(30, 12 + (b.x - a.x) / 6)} ${b.x},${b.y}`
            : `M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`;
          const ly = a.y === b.y ? a.y - Math.min(30, 12 + (b.x - a.x) / 6) / 2 - 2 : (a.y + b.y) / 2 - 3;
          return (
            <g key={`${n.parent}>${n.post.id}`} className={strong ? 'edge strong' : 'edge'}>
              <path d={d} stroke={color} strokeWidth={strong ? 1 + n.score * 2.5 : 1} fill="none" opacity={strong ? 0.95 : 0.55}>
                <title>{`${Math.round(n.score * 100)}% · ${byId[byPost.get(n.parent!)!.post.providerId]?.name ?? ''} → ${byId[n.post.providerId]?.name ?? ''}`}</title>
              </path>
              {strong && <text x={mx} y={ly} textAnchor="middle" className="edge-label" fill={color}>{Math.round(n.score * 100)}%</text>}
            </g>
          );
        })}
        {nodes.map(n => {
          const p = pos.get(n.post.id)!;
          const role = roleOf(n.post.id);
          const r = role === 'selected' ? 9 : role === 'root' ? 8 : role === 'other' ? 5 : 6.5;
          const fill = role === 'selected' ? COLORS.selected : role === 'root' ? COLORS.root : role === 'chain' ? COLORS.chain : role === 'after' ? COLORS.after : COLORS.other;
          return (
            <g key={n.post.id} className={`node ${n.post.id === focusId ? 'focus' : ''}`} transform={`translate(${p.x},${p.y})`}
              onClick={() => onFocus(n.post.id)} tabIndex={0} onKeyDown={e => e.key === 'Enter' && onFocus(n.post.id)}>
              {n.post.id === focusId && <circle r={r + 5} className="focus-ring" />}
              <circle r={r} fill={fill} />
              {role === 'root' && <text y={-r - 4} textAnchor="middle" className="node-mark">✦</text>}
              <title>{`${byId[n.post.providerId]?.name ?? n.post.providerId} · ${fmtDateTime(n.post.publishedAt)}\n${n.post.title}`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function NodeDetails({ spread, id, role, onPick, onGraph }: { spread: Spread; id: string; role: Role; onPick: (id: string) => void; onGraph?: (id: string) => void }) {
  const { byId } = useData();
  const byPost = new Map(spread.nodes.map(n => [n.post.id, n]));
  const n = byPost.get(id)!;
  const root = spread.nodes[0].post;
  const parent = n.parent ? byPost.get(n.parent)!.post : null;
  const name = (p: Post) => byId[p.providerId]?.name ?? p.providerId;
  const label: Record<Role, string> = { root: '✦ Оригінал', selected: 'Обраний допис', chain: 'Шлях до обраного', after: 'Поширилось від обраного', other: 'Інша гілка' };
  return (
    <div className="mp-item spread-details">
      <div className="post-head small">
        <span className={`badge role-${role}`}>{label[role]}</span>
        <ProviderIcon provider={byId[n.post.providerId]} size={18} />
        <span className="src">{name(n.post)}</span>
        <time dateTime={n.post.publishedAt}>{fmtDateTime(n.post.publishedAt)}</time>
        {n.parent && <span className="muted">{fmtDelta(Date.parse(n.post.publishedAt) - Date.parse(root.publishedAt))} від оригіналу · крок {n.depth}</span>}
      </div>
      <a className="mp-title" href={n.post.url} target="_blank" rel="noopener noreferrer">{n.post.title}</a>
      {parent && (
        <div className="small">
          <span className="muted">Поширилось від:</span> <b>{name(parent)}</b> <span className="muted">{fmtDateTime(parent.publishedAt)} · схожість {Math.round(n.score * 100)}%</span>
        </div>
      )}
      <div className="mp-actions small">
        {id !== spread.selectedId && <button className="btn detach" onClick={() => onPick(id)}>Будувати поширення від цього допису</button>}
        <a href={n.post.url} target="_blank" rel="noopener noreferrer">Оригінал допису ↗</a>
        {onGraph
          ? <button className="link" onClick={() => onGraph(id)}>Граф зв’язків →</button>
          : <a href={connectionsUrl(id)} target="_blank" rel="noopener noreferrer">Граф зв’язків ↗</a>}
      </div>
    </div>
  );
}

function SpreadTable({ spread, nodes, roleOf, focusId, onFocus }: {
  spread: Spread; nodes: SpreadNode[]; roleOf: (id: string) => Role; focusId: string | null; onFocus: (id: string) => void;
}) {
  const { byId } = useData();
  const byPost = new Map(spread.nodes.map(n => [n.post.id, n]));
  const t0 = Date.parse(spread.nodes[0].post.publishedAt);
  const name = (pid: string) => byId[pid]?.name ?? pid;
  return (
    <table className="table spread-table small">
      <caption className="muted">Послідовність поширення — у порядку публікації</caption>
      <thead>
        <tr><th>#</th><th>Час</th><th>Ресурс</th><th>Допис</th><th>Від кого</th><th>Схожість</th></tr>
      </thead>
      <tbody>
        {nodes.map((n, i) => {
          const parent = n.parent ? byPost.get(n.parent)!.post : null;
          const role = roleOf(n.post.id);
          return (
            <tr key={n.post.id} className={`role-${role} ${n.post.id === focusId ? 'focus' : ''}`} onClick={() => onFocus(n.post.id)}>
              <td>{i + 1}</td>
              <td>{fmtDateTime(n.post.publishedAt)}<div className="muted">{n.parent ? fmtDelta(Date.parse(n.post.publishedAt) - t0) : 'оригінал'}</div></td>
              <td>{name(n.post.providerId)}</td>
              <td><a href={n.post.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>{n.post.title}</a></td>
              <td>{parent ? <>{name(parent.providerId)}<div className="muted">{fmtDateTime(parent.publishedAt)}</div></> : '—'}</td>
              <td>{parent ? `${Math.round(n.score * 100)}%` : '—'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
