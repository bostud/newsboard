'use client';
// Мультифільтр джерел дашборда: кожне джерело — перемикач; «Усі» скидає фільтр.
// Вибір запам’ятовується окремо для кожного дашборда.
import { useEffect, useState } from 'react';
import { useData } from '@/lib/data';
import { ProviderIcon } from './ProviderIcon';

/** Приховані джерела дашборда (зберігаються в localStorage). */
export function useHiddenProviders(dashboardId: string, providers: string[]) {
  const key = `dash.${dashboardId}.hidden`;
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
      // джерела, яких уже немає в дашборді, відкидаємо
      setHidden(new Set(Array.isArray(saved) ? saved.filter((id: unknown) => typeof id === 'string' && providers.includes(id)) : []));
    } catch { setHidden(new Set()); }
  }, [key, providers.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (next: Set<string>) => { setHidden(next); localStorage.setItem(key, JSON.stringify([...next])); };
  return {
    hidden,
    toggle: (id: string) => { const next = new Set(hidden); if (next.has(id)) next.delete(id); else next.add(id); save(next); },
    showAll: () => save(new Set()),
  };
}

export function ProviderFilter({ providers, counts, hidden, onToggle, onShowAll }: {
  providers: string[];
  /** Кількість постів кожного джерела в стрічці; джерело без значення — кількість невідома, не показується */
  counts: Record<string, number | undefined>;
  hidden: Set<string>;
  onToggle: (id: string) => void;
  onShowAll: () => void;
}) {
  const { byId } = useData();
  return (
    <div className="pfilter" role="group" aria-label="Фільтр джерел">
      <button className={`chip ${hidden.size === 0 ? 'on' : ''}`} aria-pressed={hidden.size === 0} onClick={onShowAll}>Усі</button>
      {providers.map(id => {
        const on = !hidden.has(id);
        return (
          <button key={id} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onToggle(id)}
            title={on ? 'Приховати пости цього джерела' : 'Показати пости цього джерела'}>
            <ProviderIcon provider={byId[id]} size={18} />
            <span>{byId[id]?.name ?? id}</span>
            {counts[id] !== undefined && <span className="chip-count">{counts[id]}</span>}
          </button>
        );
      })}
    </div>
  );
}
