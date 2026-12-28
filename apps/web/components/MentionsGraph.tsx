'use client';
// «Персони» і «Події» як 2D-граф без ребер: вузол — кого або що згадано, розмір і число — скільки дописів
// за період. Клік по вузлу показує його дописи колонками за джерелами.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { packBoxes, type XY } from '@news/core/bubbles';
import { GENERAL_GROUP, type PostGroup } from '@news/core/groups';
import { useData } from '@/lib/data';
import type { Post } from '@/lib/types';
import { PostCard } from './PostCard';
import { ProviderIcon } from './ProviderIcon';

const KINDS = {
  persons: { search: 'Знайти персону', general: 'не згадано жодної персони' },
  events: { search: 'Знайти подію', general: 'не згадано жодної події' },
};
/** Скільки найбільших вузлів показувати, доки не натиснуто «Показати всі» */
const TOP = 50;
/** Ширина підпису і місце під два його рядки, px */
const LABEL_W = 108, LABEL_H = 34;

const radius = (count: number) => Math.min(56, 11 + Math.sqrt(count) * 5);

/** Дописи групи за джерелами: спершу джерело, що писало найбільше */
function byProvider(posts: Post[]): [string, Post[]][] {
  const m = new Map<string, Post[]>();
  for (const p of posts) m.set(p.providerId, [...(m.get(p.providerId) ?? []), p]);
  return [...m].sort((a, b) => b[1].length - a[1].length);
}

export function MentionsGraph({ kind, groups, pulsing, legend, resetKey, onOpen, onGraph }: {
  kind: keyof typeof KINDS;
  /** Групи від найбільшої, «Загальне» — остання */
  groups: PostGroup[];
  /** id вузлів, про які щойно вийшов допис */
  pulsing: ReadonlySet<string>;
  legend: ReactNode;
  /** Зміна ключа (періоду) розкладає граф заново */
  resetKey: number;
  onOpen: (id: string) => void;
  onGraph: (id: string) => void;
}) {
  const { byId } = useData();
  const stage = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const needle = q.trim().toLowerCase();
  const { shown, hidden } = useMemo(() => {
    const match = needle ? groups.filter(g => g.name.toLowerCase().includes(needle)) : groups;
    if (all || match.length <= TOP) return { shown: match, hidden: 0 };
    // щойно згадані та обраний видно завжди, навіть якщо в них один допис
    const list = match.filter((g, i) => i < TOP || g.id === GENERAL_GROUP || g.id === picked || pulsing.has(g.id));
    return { shown: list, hidden: match.length - list.length };
  }, [groups, needle, all, picked, pulsing]);

  const last = useRef<{ key: string; at: Map<string, XY> }>({ key: '', at: new Map() });
  const layout = useMemo(() => {
    if (!width) return null;
    const key = `${resetKey}|${width}|${all}|${needle}`;
    const boxes = shown.map(g => ({ id: g.id, w: Math.max(LABEL_W, radius(g.posts.length) * 2), h: radius(g.posts.length) * 2 + LABEL_H }));
    const at = packBoxes(boxes, width, last.current.key === key ? last.current.at : undefined);
    last.current = { key, at };
    const top = Math.min(0, ...boxes.map(b => at.get(b.id)!.y - b.h / 2));
    const bottom = Math.max(0, ...boxes.map(b => at.get(b.id)!.y + b.h / 2));
    return { at, top, height: bottom - top };
  }, [shown, width, resetKey, all, needle]);

  const current = groups.find(g => g.id === picked);
  const columns = current ? byProvider(current.posts) : [];
  useEffect(() => { if (picked) details.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [picked]);

  return (
    <>
      <div className="mgraph">
        <div className="mgraph-main">
          <div className="row wrap">
            <input type="search" className="search" value={q} onChange={e => setQ(e.target.value)} placeholder={KINDS[kind].search} aria-label={KINDS[kind].search} />
            {(hidden > 0 || all) && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Лише найбільші' : `Показати всі (ще ${hidden})`}</button>}
          </div>
          <div ref={stage} className="mgraph-stage" style={{ height: Math.max(320, layout?.height ?? 0) }}>
            {layout && shown.map(g => {
              const p = layout.at.get(g.id)!, r = radius(g.posts.length);
              const cls = ['mnode', g.id === GENERAL_GROUP && 'general', g.id === picked && 'on', pulsing.has(g.id) && 'pulse'].filter(Boolean).join(' ');
              return (
                <button key={g.id} className={cls} aria-pressed={g.id === picked} title={`${g.name} — дописів: ${g.posts.length}`}
                  onClick={() => setPicked(g.id === picked ? null : g.id)}
                  style={{ width: Math.max(LABEL_W, r * 2), transform: `translate(calc(${width / 2 + p.x}px - 50%), ${p.y - r - LABEL_H / 2 - layout.top}px)` }}>
                  <span className="mnode-dot" style={{ width: r * 2, height: r * 2 }}>{g.posts.length}</span>
                  <span className="mnode-label">{g.name}</span>
                </button>
              );
            })}
            {shown.length === 0 && <p className="muted">{needle ? 'Нічого не знайдено' : 'Немає дописів за цей період'}</p>}
          </div>
        </div>
        {legend}
      </div>
      <p className="muted small">
        Число у вузлі — скільки дописів за період; допис може бути в кількох вузлах. «Загальне» — {KINDS[kind].general}.
        Вузол пульсує хвилину після нового допису. Клік по вузлу показує його дописи. Згадки визначають прості правила, тож можливі пропуски.
      </p>
      <div ref={details}>
        {current && (
          <>
            <h2 className="group">{current.name} <span className="muted small">дописів: {current.posts.length} · джерел: {columns.length}</span></h2>
            <div className="columns">
              {columns.map(([pid, list]) => (
                <div className="col" key={pid}>
                  <div className="col-head"><ProviderIcon provider={byId[pid]} size={24} /> {byId[pid]?.name ?? pid} <span className="muted small">{list.length}</span></div>
                  {list.map(p => <PostCard key={p.id} post={p} compact onOpen={onOpen} onGraph={onGraph} />)}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
