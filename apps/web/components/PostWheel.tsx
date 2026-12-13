'use client';
// «Колесо» постів обраного вузла: барабан, що крутиться коліщатком миші, стрілками або свайпом.
// Першим показано найновіший пост; «Знайти зв’язки» відкриває граф навколо поста в новій вкладці.
import { useEffect, useRef, useState } from 'react';
import type { Post } from '@/lib/types';
import { fmtTime, useData } from '@/lib/data';
import { fmtAge, fmtDelta } from '@/lib/graph';
import { ProviderIcon } from './ProviderIcon';

const ANGLE = 24; // градусів між сусідніми картками на барабані
const ITEM_H = 150; // висота картки, px
const RADIUS = Math.round(ITEM_H / 2 / Math.tan((ANGLE / 2) * (Math.PI / 180)));
const VISIBLE = 3; // скільки карток видно з кожного боку від поточної
const WHEEL_STEP = 60; // накопичене прокручування для зсуву на одну картку

export const connectionsUrl = (postId: string) => `/graph#${encodeURIComponent(postId)}`;

export function PostWheel({ title, posts, markId, now, refTime = null, onClose }: {
  title: string;
  posts: Post[];
  /** Пост, який варто позначити (обраний вузол у режимі постів) */
  markId?: string;
  now: number;
  /** Час обраного поста: тоді біля кожного поста показано зсув від нього, а не «скільки тому» */
  refTime?: number | null;
  onClose: () => void;
}) {
  const { byId } = useData();
  const [i, setI] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const acc = useRef(0);
  const touchY = useRef<number | null>(null);
  const last = Math.max(0, posts.length - 1);
  const cur = Math.min(i, last);
  const step = (d: number) => setI(x => Math.min(last, Math.max(0, Math.min(x, last) + d)));

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault(); // крутимо барабан, а не сторінку чи камеру графа
      acc.current += e.deltaY;
      if (Math.abs(acc.current) >= WHEEL_STEP) { step(Math.sign(acc.current)); acc.current = 0; }
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <aside className="wheel" ref={root} aria-label={`Пости: ${title}`}
      onPointerDown={e => { if (e.pointerType !== 'mouse') touchY.current = e.clientY; }}
      onPointerMove={e => {
        if (touchY.current === null) return;
        const dy = e.clientY - touchY.current;
        if (Math.abs(dy) > 40) { step(dy < 0 ? 1 : -1); touchY.current = e.clientY; }
      }}
      onPointerUp={() => { touchY.current = null; }}
      onPointerCancel={() => { touchY.current = null; }}>
      <div className="wheel-head">
        <strong className="wheel-title">{title}</strong>
        <span className="muted small">{posts.length ? `${cur + 1} / ${posts.length}` : '0'}</span>
        <button className="btn" onClick={onClose} aria-label="Закрити">✕</button>
      </div>
      <div className="wheel-drum" style={{ ['--h' as string]: `${ITEM_H}px` }}>
        {/* ротор відсунуто на радіус барабана: поточна картка опиняється в площині екрана, без збільшення */}
        <div className="wheel-rotor" style={{ transform: `translateZ(${-RADIUS}px)` }}>
        {posts.map((p, k) => {
          const d = k - cur;
          if (Math.abs(d) > VISIBLE) return null;
          const prov = byId[p.providerId];
          const on = d === 0;
          return (
            <article key={p.id} className={`wheel-item ${on ? 'on' : ''} ${p.id === markId ? 'mark' : ''}`}
              style={{ transform: `rotateX(${-d * ANGLE}deg) translateZ(${RADIUS}px)`, opacity: on ? 1 : 1 - Math.abs(d) * 0.25, zIndex: 10 - Math.abs(d) }}
              onClick={() => !on && setI(k)} aria-current={on || undefined}>
              <div className="post-head">
                <ProviderIcon provider={prov} size={20} />
                <span className="src">{prov?.name ?? p.providerId}</span>
                <time dateTime={p.publishedAt} title={new Date(p.publishedAt).toLocaleString('uk-UA')}>{fmtTime(p.publishedAt)}</time>
                <span className="muted small">{refTime === null ? fmtAge(now - Date.parse(p.publishedAt)) : fmtDelta(Date.parse(p.publishedAt) - refTime)}</span>
                {p.id === markId && <span className="tag">обраний</span>}
              </div>
              <h3>{p.title}</h3>
              {on && (
                <div className="post-actions">
                  <button className="btn primary" onClick={() => window.open(connectionsUrl(p.id), '_blank', 'noopener')}>Знайти зв’язки ↗</button>
                  {p.url && <a href={p.url} target="_blank" rel="noopener noreferrer">Оригінал ↗</a>}
                </div>
              )}
            </article>
          );
        })}
        </div>
        {posts.length === 0 && <p className="muted">Немає постів</p>}
      </div>
      <p className="muted small wheel-hint">Коліщатко миші, ↑/↓ або свайп — гортати. Esc — закрити.</p>
    </aside>
  );
}
