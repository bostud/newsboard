'use client';
import Link from 'next/link';
import { api } from '@/lib/api';
import { countryName, useData, LANGS } from '@/lib/data';
import { usePref, useRating } from '@/lib/hooks';
import { count, fmtPoints, places } from '@/lib/ratings';
import type { ProviderRating } from '@/lib/types';
import { DashboardsRating } from '@/components/DashboardsRating';
import { ProviderIcon } from '@/components/ProviderIcon';

const TABS = [['providers', 'Провайдери'], ['dashboards', 'Дашборди']] as const;
type Tab = (typeof TABS)[number][0];

export default function RatingsPage() {
  // вкладка зберігається: після перегляду дашборда «Назад» повертає до того самого рейтингу
  const [tab, setTab] = usePref<Tab>('ratings.tab', 'providers', TABS.map(([t]) => t));
  return (
    <section>
      <h1>Рейтинги</h1>
      <div className="toolbar row wrap">
        <div className="seg" role="tablist" aria-label="Рейтинги">
          {TABS.map(([t, label]) => (
            <button key={t} id={`tab-${t}`} role="tab" aria-selected={tab === t} aria-controls="ratings-panel" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{label}</button>
          ))}
        </div>
      </div>
      <div id="ratings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'providers' ? <ProvidersRating /> : <DashboardsRating />}
      </div>
    </section>
  );
}

function ProvidersRating() {
  const { byId, providers } = useData();
  const { list, error } = useRating<ProviderRating>(api.providerRatings);
  const place = places(list?.map(r => r.points) ?? []);
  const rest = providers.length - (list?.length ?? 0);
  return (
    <>
      <p className="muted">1 бал — за кожного користувача, який додав провайдера хоча б до одного свого дашборда. Готові дашборди не враховуються.</p>
      {error && <p className="err">Сервер недоступний: {error}</p>}
      {!list && !error && <p className="muted">Завантаження…</p>}
      {list?.length === 0 && <p>Поки ніхто не створив дашборда. <Link href="/dashboards/new">Створити перший</Link></p>}
      {!!list?.length && (
        <div className="table-wrap"><table className="table rank-table">
          <thead><tr><th className="num">Місце</th><th>Провайдер</th><th className="num">Балів</th><th className="num">Дашбордів</th><th>Мова</th><th>Країна</th></tr></thead>
          <tbody>
            {list.map((r, i) => {
              const p = byId[r.id];
              return (
                <tr key={r.id}>
                  <td className="num">{place[i]}</td>
                  <td><span className="row"><ProviderIcon provider={p} size={24} />{p ? <a href={p.site} target="_blank" rel="noopener noreferrer">{p.name}</a> : r.id}</span></td>
                  <td className="num"><b>{fmtPoints(r.points)}</b></td>
                  <td className="num">{r.dashboards}</td>
                  <td>{p && (LANGS[p.lang] ?? p.lang)}</td>
                  <td>{p && countryName(p.country)}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
      {!!list?.length && rest > 0 && <p className="muted small">Поки без балів: {count(rest, 'провайдер', 'провайдери', 'провайдерів')}. <Link href="/providers">Усі провайдери</Link></p>}
    </>
  );
}
