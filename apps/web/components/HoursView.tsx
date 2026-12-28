'use client';
// «Порівняння» за годинами: рядок — година публікації, колонка — джерело. У клітинці — скільки дописів
// джерело опублікувало за цю годину (що більше, то насиченіший колір) і самі дописи.
import { useMemo, useState } from 'react';
import { groupByHour } from '@news/core/groups';
import { fmtDate, fmtTime, useData } from '@/lib/data';
import type { Post } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';

/** Скільки дописів клітинки видно, доки рядок не розгорнуто */
const PREVIEW = 3;

export function HoursView({ providers, posts, truncated, onOpen }: {
  providers: string[];
  posts: Post[];
  /** На сторінці не всі дописи: найстаріша година може бути неповною */
  truncated: boolean;
  onOpen: (id: string) => void;
}) {
  const { byId } = useData();
  const rows = useMemo(() => groupByHour(posts), [posts]);
  const totals = useMemo(() => {
    const t: Record<string, number> = {};
    for (const p of posts) t[p.providerId] = (t[p.providerId] ?? 0) + 1;
    return t;
  }, [posts]);
  const max = Math.max(1, ...rows.flatMap(r => Object.values(r.byProvider).map(l => l.length)));
  const [open, setOpen] = useState<Set<number>>(new Set());
  const toggle = (h: number) => setOpen(cur => { const next = new Set(cur); if (!next.delete(h)) next.add(h); return next; });

  return (
    <>
      <div className="hours" tabIndex={0} role="region" aria-label="Дописи джерел за годинами">
        <table>
          <thead>
            <tr>
              <th scope="col">Година</th>
              {providers.map(pid => (
                <th scope="col" key={pid}>
                  <span className="row"><ProviderIcon provider={byId[pid]} size={22} /> {byId[pid]?.name ?? pid} <span className="muted small">{totals[pid] ?? 0}</span></span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const from = new Date(r.start).toISOString();
              const newDay = i === 0 || fmtDate(from) !== fmtDate(new Date(rows[i - 1].start).toISOString());
              const expanded = open.has(r.start);
              const long = Object.values(r.byProvider).some(l => l.length > PREVIEW);
              return (
                <tr key={r.start}>
                  <th scope="row">
                    {newDay && <span className="small hours-day">{fmtDate(from)}</span>}
                    <span>{fmtTime(from)}–{fmtTime(new Date(r.start + 3_600_000).toISOString())}</span>
                    <span className="muted small">усього: {r.total}</span>
                    {truncated && i === rows.length - 1 && <span className="muted small">може бути неповною</span>}
                    {long && <button className="link small" aria-expanded={expanded} onClick={() => toggle(r.start)}>{expanded ? 'Згорнути' : 'Показати всі'}</button>}
                  </th>
                  {providers.map(pid => {
                    const list = r.byProvider[pid] ?? [];
                    const shown = expanded ? list : list.slice(0, PREVIEW);
                    return (
                      <td key={pid} style={list.length ? { background: `color-mix(in srgb, var(--accent2) ${Math.round(5 + (list.length / max) * 30)}%, var(--card))` } : undefined}>
                        <strong className={list.length ? 'hours-count' : 'hours-count muted'}>{list.length}</strong>
                        {shown.map(p => (
                          <button key={p.id} className="hours-post" title={p.title} onClick={() => onOpen(p.id)}>
                            <time dateTime={p.publishedAt}>{fmtTime(p.publishedAt)}</time> {p.title}
                          </button>
                        ))}
                        {shown.length < list.length && <button className="link small" onClick={() => toggle(r.start)}>ще {list.length - shown.length}</button>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Рядок — година публікації, число — скільки дописів вийшло в джерела за цю годину; насиченіший колір — більше дописів.
        {truncated && ` Показано ${posts.length} найновіших дописів дашборда.`}
      </p>
    </>
  );
}
