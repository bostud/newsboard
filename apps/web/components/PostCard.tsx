'use client';
import type { Post } from '@/lib/types';
import { fmtTime, useData } from '@/lib/data';
import { ProviderIcon } from './ProviderIcon';

export function PostCard({ post, fresh, onOpen, onGraph, onInspect, compact }: {
  post: Post; fresh?: boolean; onOpen?: (id: string) => void;
  /** Перейти на граф зв’язків допису */
  onGraph?: (id: string) => void;
  /** Показати, на які слова допису спрацювали ловці */
  onInspect?: (post: Post) => void;
  compact?: boolean;
}) {
  const { byId, meta } = useData();
  const prov = byId[post.providerId];
  const places = post.locations.map(id => meta.places.find(p => p.id === id)?.name).filter(Boolean);
  const summary = post.summary.length > 220 ? `${post.summary.slice(0, 220)}…` : post.summary;
  return (
    <article className={`post ${fresh ? 'fresh' : ''}`} tabIndex={0}
      onClick={e => { if (!(e.target as HTMLElement).closest('a')) onOpen?.(post.id); }}
      onKeyDown={e => { if (e.key === 'Enter') onOpen?.(post.id); }}>
      <div className="post-head">
        <ProviderIcon provider={prov} size={22} />
        <span className="src">{prov?.name ?? post.providerId}</span>
        <time dateTime={post.publishedAt}>{fmtTime(post.publishedAt)}</time>
        <span className="tag">{post.lang}</span>
        {places.map(n => <span key={n} className="tag loc">📍 {n}</span>)}
      </div>
      <h3>{post.title}</h3>
      {!compact && summary && <p>{summary}</p>}
      {(onOpen || onGraph || onInspect) && (
        <div className="post-actions">
          {onInspect && <button className="link" onClick={e => { e.stopPropagation(); onInspect(post); }}>Дослідити збіги</button>}
          {onOpen && <button className="link">Як це поширюється →</button>}
          {onGraph && <button className="link" onClick={e => { e.stopPropagation(); onGraph(post.id); }}>Граф зв’язків →</button>}
          {post.url && <a href={post.url} target="_blank" rel="noopener noreferrer">Оригінал ↗</a>}
        </div>
      )}
    </article>
  );
}
