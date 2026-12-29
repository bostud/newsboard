'use client';
// Легенда джерел: останній допис (час — посилання на нього), дописів за період і кого/що в останньому дописі
// згадано. Спершу джерело з найновішим дописом.
import { useMemo } from 'react';
import { fmtDate, fmtDateTime, fmtTime, useData } from '@/lib/data';
import type { Post } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';

export function ProvidersLegend({ providers, posts, period, title, mentionsOf }: {
  providers: string[];
  /** Дописи за період, найновіші першими */
  posts: Post[];
  period: string;
  /** Заголовок колонки згадок: «Локації», «Персони», «Події» */
  title: string;
  mentionsOf: (p: Post) => string[];
}) {
  const { byId } = useData();
  const rows = useMemo(() => {
    const m = new Map(providers.map(id => [id, { id, last: null as Post | null, total: 0 }]));
    for (const p of posts) {
      const r = m.get(p.providerId);
      if (!r) continue;
      r.last ??= p;
      r.total++;
    }
    return [...m.values()].sort((a, b) => (b.last?.publishedAt ?? '').localeCompare(a.last?.publishedAt ?? ''));
  }, [providers, posts]);
  const today = fmtDate(new Date().toISOString());

  return (
    <details className="plegend" open>
      <summary>Джерела · {period}</summary>
      <div className="plegend-body">
        <table>
          <thead><tr><th scope="col">Джерело</th><th scope="col">Останній</th><th scope="col" title={`Дописів за період: ${period}`}>Дописів</th><th scope="col">{title}</th></tr></thead>
          <tbody>
            {rows.map(({ id, last, total }) => {
              const names = last ? mentionsOf(last) : [];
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
                  <td>{names.length ? names.join(', ') : <span className="muted">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
