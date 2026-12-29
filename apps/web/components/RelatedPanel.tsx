'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { clientConfig } from '@/lib/config';
import type { Post, ReactionType, RelatedPost } from '@/lib/types';
import { PostCard } from './PostCard';
import { ProviderIcon } from './ProviderIcon';

const ORDER: ReactionType[] = ['repeat', 'retell', 'distortion', 'refute', 'reaction', 'similar'];

/** Панель «Як це поширюється»: хто ще опублікував схоже і як саме відреагував. Оновлюється з інтервалом NEXT_PUBLIC_RELATED_REFRESH_SECONDS. */
export function RelatedPanel({ postId, onClose, onSpread, onGraph }: {
  postId: string; onClose: () => void; onSpread?: (postId: string) => void; onGraph?: (postId: string) => void;
}) {
  const { byId, meta } = useData();
  const [data, setData] = useState<{ post: Post; related: RelatedPost[] } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => api.related(postId).then(d => alive && (setData(d), setError(false))).catch(() => alive && setError(true));
    setData(null);
    load();
    const t = setInterval(load, clientConfig.relatedRefreshMs);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => { alive = false; clearInterval(t); window.removeEventListener('keydown', esc); };
  }, [postId, onClose]);

  const groups = new Map<ReactionType, RelatedPost[]>();
  for (const r of data?.related ?? []) groups.set(r.reaction, [...(groups.get(r.reaction) ?? []), r]);

  return (
    <aside className="panel" aria-label="Як це поширюється">
      <div className="row between"><h2>Як це поширюється</h2><button className="btn" onClick={onClose} aria-label="Закрити">✕</button></div>
      {error && <p className="err">Не вдалося завантажити.</p>}
      {!data && !error && <p className="muted">Шукаю споріднені публікації…</p>}
      {data && (
        <>
          <PostCard post={data.post} />
          {(onSpread || onGraph) && (
            <p className="row wrap">
              {onSpread && <button className="btn" onClick={() => onSpread(data.post.id)}>Карта поширення →</button>}
              {onGraph && <button className="btn" onClick={() => onGraph(data.post.id)}>Граф зв’язків →</button>}
            </p>
          )}
          <p className="muted small">Пошук серед усіх джерел порталу за {meta.relatedWindowHours} год. Тип реакції визначають прості правила: це оцінка системи, а не вердикт.</p>
          {data.related.length === 0 && <p>Поки що інші джерела не публікували схожого.</p>}
          {ORDER.filter(t => groups.has(t)).map(t => (
            <div key={t}>
              <h3 className={`rtype rt-${t}`}>{meta.reactions[t] ?? t} <span className="muted small">{groups.get(t)!.length}</span></h3>
              {groups.get(t)!.map(r => (
                <div className="rel-item" key={r.post.id}>
                  <ProviderIcon provider={byId[r.post.providerId]} size={20} />
                  <div>
                    <a href={r.post.url} target="_blank" rel="noopener noreferrer">{r.post.title}</a>
                    <div className="muted small">
                      {byId[r.post.providerId]?.name} · {r.delayMinutes >= 0 ? `+${r.delayMinutes}` : r.delayMinutes} хв · схожість {Math.round(r.score * 100)}%
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </aside>
  );
}
