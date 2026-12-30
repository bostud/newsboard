'use client';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { providerMatcher } from '@/lib/search';
import type { Dashboard } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';

/** Створення нового дашборда, редагування свого або копіювання чужого. */
export function DashboardEditor({ source }: { source?: Dashboard | null }) {
  const router = useRouter();
  const { providers, meta } = useData();
  const editing = !!source?.mine;
  const [name, setName] = useState(source ? (editing ? source.name : `${source.name} (копія)`) : '');
  const [chosen, setChosen] = useState<string[]>(source?.providers ?? []);
  const [isPublic, setPublic] = useState(editing ? source!.isPublic : false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const found = useMemo(() => providers.filter(providerMatcher(q)), [providers, q]);

  const toggle = (id: string) => setChosen(c => (c.includes(id) ? c.filter(x => x !== id) : [...c, id]));

  async function save() {
    if (!chosen.length) return setError('Оберіть хоча б одного провайдера.');
    if (chosen.length > meta.limits.dashboardMaxProviders) return setError(`Не більше ${meta.limits.dashboardMaxProviders} провайдерів.`);
    setBusy(true); setError(null);
    const input = { name: name.trim() || 'Мій дашборд', providers: chosen, isPublic, forkedFrom: editing ? undefined : source?.id ?? null };
    try {
      const d = editing ? await api.updateDashboard(source!.id, input) : await api.createDashboard(input);
      router.push(`/dashboards/${d.id}`);
    } catch (e) {
      setError(`Не вдалося зберегти: ${(e as Error).message}`);
      setBusy(false);
    }
  }

  async function remove() {
    if (!source) return;
    await api.deleteDashboard(source.id).catch(() => {});
    router.push('/');
  }

  return (
    <section>
      <h1>{editing ? 'Налаштувати дашборд' : source ? 'Копіювати дашборд' : 'Новий дашборд'}</h1>
      <label className="field">Назва
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Наприклад, Енергетика" maxLength={meta.limits.dashboardNameMax} />
      </label>
      <label className="check"><input type="checkbox" checked={isPublic} onChange={e => setPublic(e.target.checked)} /> Зробити публічним: інші користувачі побачать його на порталі та в рейтингу, зможуть оцінити й скопіювати</label>
      {source?.rating && !editing && !source.rating.mine?.copied && <p className="muted small">Коли збережете копію, оригінал автоматично отримає від вас 5 зірочок (1 бал).</p>}
      <h2>Провайдери <span className="muted small">обрано {chosen.length}</span></h2>
      <div className="row wrap provider-search">
        <input type="search" className="search" value={q} onChange={e => setQ(e.target.value)}
          placeholder="Назва, сайт, країна або мова" aria-label="Пошук провайдерів" maxLength={100} />
        {q.trim() && <span className="muted small" role="status">знайдено {found.length} з {providers.length}</span>}
      </div>
      <div className="pick">
        {found.map(p => (
          <label key={p.id} className={`pick-item ${chosen.includes(p.id) ? 'on' : ''}`}>
            <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} />
            <ProviderIcon provider={p} size={32} />
            <span>{p.name}</span>
            <span className="muted small">{p.lang}</span>
          </label>
        ))}
      </div>
      {error && <p className="err">{error}</p>}
      <div className="row">
        <button className="btn primary" onClick={save} disabled={busy}>Зберегти</button>
        {editing && <button className="btn danger" onClick={remove}>Видалити</button>}
        <button className="btn" onClick={() => router.back()}>Скасувати</button>
      </div>
    </section>
  );
}
