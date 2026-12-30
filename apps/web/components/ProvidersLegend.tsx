'use client';
// Легенда джерел: останній допис (час — посилання на нього), дописів за період і кого/що джерело згадує найчастіше:
// % його дописів за період. Спершу джерело з найновішим дописом.
import { useMemo } from 'react';
import { mentionShares, type Mention } from '@news/core/groups';
import { fmtDate, fmtDateTime, fmtShare, fmtTime, useData } from '@/lib/data';
import type { Post } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';

/** Скільки найчастіших згадок показувати в клітинці; у підказці — більше */
const TOP = 3, TOP_HINT = 12;

export function ProvidersLegend({ providers, posts, period, title, mentionsOf, nameOf }: {
  providers: string[];
  /** Дописи за період, найновіші першими */
  posts: Post[];
  period: string;
  /** Заголовок колонки згадок: «Локації», «Персони», «Події», «Теми» */
  title: string;
  mentionsOf: (p: Post) => Mention[];
  /** Назва згадки за id */
  nameOf: ReadonlyMap<string, string>;
}) {
  const { byId } = useData();
  const rows = useMemo(() => {
    const m = new Map(providers.map(id => [id, { id, last: null as Post | null, posts: [] as Post[] }]));
    for (const p of posts) {
      const r = m.get(p.providerId);
      if (!r) continue;
      r.last ??= p;
      r.posts.push(p);
    }
    return [...m.values()]
      .sort((a, b) => (b.last?.publishedAt ?? '').localeCompare(a.last?.publishedAt ?? ''))
      .map(r => ({ id: r.id, last: r.last, total: r.posts.length, shares: mentionShares(r.posts, mentionsOf) }));
  }, [providers, posts, mentionsOf]);
  const today = fmtDate(new Date().toISOString());

  return (
    <details className="plegend" open>
      <summary>Джерела · {period}</summary>
      <div className="plegend-body">
        <table>
          <thead><tr><th scope="col">Джерело</th><th scope="col">Останній</th><th scope="col" title={`Дописів за період: ${period}`}>Дописів</th><th scope="col" title={`Найчастіші: % дописів джерела за період (${period})`}>{title}, %</th></tr></thead>
          <tbody>
            {rows.map(({ id, last, total, shares }) => {
              const time = last && (fmtDate(last.publishedAt) === today ? fmtTime(last.publishedAt) : fmtDateTime(last.publishedAt));
              return (
                <tr key={id}>
                  <th scope="row"><span className="row"><ProviderIcon provider={byId[id]} size={18} /> {byId[id]?.name ?? id}</span></th>
                  <td>
                    {!last ? <span className="muted">—</span>
                      : last.url ? <a href={last.url} target="_blank" rel="noopener noreferrer" title={`Перейти на допис: ${last.title}`}><time dateTime={last.publishedAt}>{time}</time></a>
                        : <time dateTime={last.publishedAt} title={last.title}>{time}</time>}
                  </td>
                  <td>{total}</td>
                  <td title={shares.slice(0, TOP_HINT).map(s => `${nameOf.get(s.id) ?? s.id} — ${s.posts} з ${total}`).join('\n')}>
                    {shares.length === 0 && <span className="muted">—</span>}
                    {shares.slice(0, TOP).map(s => <span key={s.id} className="pl-share">{nameOf.get(s.id) ?? s.id} <b>{fmtShare(s.share)}</b></span>)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
