'use client';
import Link from 'next/link';
import { useCallback } from 'react';
import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { useRating } from '@/lib/hooks';
import { count, fmtPoints, places } from '@/lib/ratings';
import type { Dashboard } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';
import { StarRating } from './StarRating';

const ICONS_MAX = 10;

/** Публічні дашборди користувачів за рейтингом; author — лише одного автора, без місць у загальному рейтингу. */
export function DashboardsRating({ author }: { author?: string }) {
  const { byId } = useData();
  const { list, error, load } = useRating<Dashboard>(useCallback(() => api.dashboardRatings(author), [author]));
  const place = places(list?.map(d => d.rating?.points ?? 0) ?? []);
  return (
    <>
      <p className="muted">Публічні дашборди користувачів. Один користувач дає дашборду від 0 до 1 бала: 0–5 зірочок, кожна — 0,2 бала. Копіювання собі — автоматично 5 зірочок.</p>
      {error && <p className="err">Сервер недоступний: {error}</p>}
      {!list && !error && <p className="muted">Завантаження…</p>}
      {author && list?.length === 0 && <p>У цього користувача немає публічних дашбордів.</p>}
      {!author && list?.length === 0 && <p>Публічних дашбордів ще немає. Відкрийте свій дашборд і натисніть «Зробити публічним» або <Link href="/dashboards/new">створіть новий</Link>.</p>}
      {!!list?.length && (
        <ol className={`rank ${author ? 'by-author' : ''}`}>
          {list.map((d, i) => {
            const url = `/dashboards/${encodeURIComponent(d.id)}`;
            return (
              <li key={d.id} className="rank-item">
                {!author && <span className="rank-place" aria-label={`Місце ${place[i]}`}>{place[i]}</span>}
                <div className="rank-main">
                  <Link className="rank-name" href={url}>{d.name}</Link> {d.mine && <span className="tag">мій</span>}
                  {!author && d.authorId && (
                    <div className="small muted">Автор: <Link href={`/authors/${d.authorId}`} title="Усі публічні дашборди цього користувача">{d.authorId}</Link></div>
                  )}
                  <div className="icons">
                    {d.providers.slice(0, ICONS_MAX).map(id => <ProviderIcon key={id} provider={byId[id]} size={24} />)}
                    {d.providers.length > ICONS_MAX && <span className="muted small">+{d.providers.length - ICONS_MAX}</span>}
                  </div>
                </div>
                <div className="rank-points">
                  <b>{fmtPoints(d.rating?.points ?? 0)}</b>
                  <span className="muted small">{count(d.rating?.votes ?? 0, 'оцінка', 'оцінки', 'оцінок')}</span>
                  <span className="muted small">{count(d.rating?.copies ?? 0, 'копія', 'копії', 'копій')}</span>
                </div>
                <div className="rank-actions">
                  {d.mine ? <span className="muted small">свій дашборд оцінити не можна</span> : (
                    <>
                      <StarRating dashboard={d} onRated={load} />
                      <Link className="btn" href={`${url}/edit`}>Копіювати собі</Link>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
