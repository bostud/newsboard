'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, type DashboardLists } from '@/lib/api';
import { DashboardCard } from '@/components/DashboardCard';

export default function PortalPage() {
  const [lists, setLists] = useState<DashboardLists | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.dashboards().then(setLists).catch(e => setError(String(e.message || e))); }, []);

  return (
    <section>
      <div className="row between">
        <h1>Портал</h1>
        <Link className="btn primary" href="/dashboards/new">+ Створити дашборд</Link>
      </div>
      {error && <p className="err">Сервер недоступний: {error}</p>}
      {!lists && !error && <p className="muted">Завантаження…</p>}
      {lists && (
        <>
          {lists.mine.length > 0 && <><h2>Мої дашборди</h2><div className="grid">{lists.mine.map(d => <DashboardCard key={d.id} d={d} />)}</div></>}
          <h2>Готові дашборди</h2>
          <div className="grid">{lists.presets.map(d => <DashboardCard key={d.id} d={d} />)}</div>
          {lists.community.length > 0 && <><h2>Від спільноти</h2><div className="grid">{lists.community.map(d => <DashboardCard key={d.id} d={d} />)}</div></>}
        </>
      )}
    </section>
  );
}
