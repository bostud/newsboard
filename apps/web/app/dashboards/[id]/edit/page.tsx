'use client';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { Dashboard } from '@/lib/types';
import { DashboardEditor } from '@/components/DashboardEditor';

export default function EditDashboardPage() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Dashboard | null | undefined>(undefined);
  useEffect(() => { api.dashboard(id).then(setD).catch(() => setD(null)); }, [id]);
  if (d === undefined) return <p className="muted">Завантаження…</p>;
  if (d === null) return <p>Дашборд не знайдено.</p>;
  return <DashboardEditor source={d} />;
}
