'use client';
// Пошук персони зі зв’язками: підказки з сервера за початком імені, вибір мишею або стрілками й Enter.
import { useEffect, useId, useState } from 'react';
import { api, type PersonFilter } from '@/lib/api';
import { useDebounced } from '@/lib/person-links';
import { count } from '@/lib/ratings';
import type { PersonCount } from '@/lib/types';

export function PersonSearch({ filter, onPick }: {
  /** Серед яких дописів шукати: джерела й період */
  filter: () => PersonFilter;
  onPick: (p: { id: string; name: string }) => void;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ name: string; list: PersonCount[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const name = useDebounced(text.trim(), 250);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    // порожній рядок — найзгадуваніші персони
    api.persons(filter(), name).then(list => { if (alive) { setFound({ name, list }); setFailed(false); setAt(0); } }).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [name, open, filter]);

  const list = found?.list ?? [];
  const pick = (p: PersonCount) => { onPick({ id: p.id, name: p.name }); setText(''); setOpen(false); };
  return (
    <div className="combo">
      <input type="search" role="combobox" className="search" value={text} placeholder="Персона або команда" aria-label="Знайти персону або команду"
        aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && list[at] ? `${id}-${at}` : undefined}
        onChange={e => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt(i => Math.min(i + 1, list.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(i - 1, 0)); }
          else if (e.key === 'Enter' && open && list[at] && found?.name === text.trim()) pick(list[at]);
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {open && (found || failed) && (
        <ul id={`${id}-list`} role="listbox" className="combo-list" aria-label="Персони">
          {list.map((p, i) => (
            // mousedown, а не click: інакше поле втратить фокус і перелік зникне раніше за вибір
            <li key={p.id} id={`${id}-${i}`} role="option" aria-selected={i === at} className={i === at ? 'on' : ''}
              onMouseDown={e => { e.preventDefault(); pick(p); }} onMouseEnter={() => setAt(i)}>
              {p.name} <span className="muted small">{p.kind === 'team' ? 'команда · ' : ''}{count(p.posts, 'допис', 'дописи', 'дописів')}</span>
            </li>
          ))}
          {!list.length && <li className="muted small">{failed ? 'Не вдалося завантажити перелік' : 'Немає зв’язків за цей період'}</li>}
        </ul>
      )}
    </div>
  );
}
