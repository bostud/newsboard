'use client';
import Link from 'next/link';
import type { Dashboard } from '@/lib/types';
import { useData } from '@/lib/data';
import { ProviderIcon } from './ProviderIcon';

export function DashboardCard({ d }: { d: Dashboard }) {
  const { byId } = useData();
  return (
    <Link className="card" href={`/dashboards/${encodeURIComponent(d.id)}`}>
      <div className="card-title">
        {d.name} {d.isPreset && <span className="tag">готовий</span>} {d.mine && !d.isPublic && <span className="tag">приватний</span>}
      </div>
      <div className="icons">{d.providers.map(id => <ProviderIcon key={id} provider={byId[id]} size={24} />)}</div>
      <div className="muted small">{d.providers.length} провайдер(ів){d.forkedFrom ? ' · копія' : ''}</div>
    </Link>
  );
}
