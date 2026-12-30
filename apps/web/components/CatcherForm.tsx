'use client';
import { useDeferredValue, useMemo, useState } from 'react';
import { CATCHER_COUNT_MAX, CATCHER_QUERY_MAX, catchPosts, isCatcherQuery } from '@news/core/catchers';
import { fmtShare, useData } from '@/lib/data';
import { KIND_LABEL } from '@/lib/monitor';
import type { Catcher, CatcherInput, CatcherKind, Post } from '@/lib/types';

const PALETTE = ['#e11d48', '#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#a16207', '#db2777'];
const DEFAULT_BACKGROUND = '#fff7ed';

const HELP: Record<CatcherKind, { placeholder: string; hint: string }> = {
  pattern: { placeholder: 'дрон*|БпЛА|ракет* удар*', hint: '* — будь-які літери в слові, | — або. Слово без * має збігтися цілком.' },
  phrase: { placeholder: 'ракетна атака', hint: 'Слова поруч і в такому порядку, у будь-якій формі: «ракетної атаки» теж підходить.' },
  context: { placeholder: 'дрон, шахед, БпЛА', hint: 'Будь-що з переліченого через кому, у будь-якій формі. Ловець спрацьовує, коли згадувань за вибраний період більше за поріг.' },
};

export function CatcherForm({ source, index, posts, period, onSave, onDelete, onCancel }: {
  /** Ловець, якого змінюють; null — новий */
  source: Catcher | null;
  /** Котрий за рахунком: від цього залежить початковий колір */
  index: number;
  /** Дописи періоду: на них показано, що спіймає ця умова */
  posts: Post[];
  period: string;
  onSave: (input: CatcherInput) => Promise<unknown>;
  onDelete: () => Promise<unknown>;
  onCancel: () => void;
}) {
  const { meta } = useData();
  const [name, setName] = useState(source?.name ?? '');
  const [kind, setKind] = useState<CatcherKind>(source?.kind ?? 'context');
  const [query, setQuery] = useState(source?.query ?? '');
  const [minCount, setMinCount] = useState(source?.kind === 'context' ? source.minCount : 3);
  const [color, setColor] = useState(source?.color ?? PALETTE[index % PALETTE.length]);
  const [background, setBackground] = useState(source?.background ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const input: CatcherInput = { name: name.trim() || query.trim().slice(0, meta.limits.dashboardNameMax), kind, query: query.trim(), minCount: kind === 'context' ? minCount : 0, color, background };
  const valid = isCatcherQuery(input);
  const late = useDeferredValue(input.query);
  const preview = useMemo(
    () => (isCatcherQuery({ kind, query: late }) ? catchPosts({ kind, query: late, minCount, name: '', color: '', background: null }, posts) : null),
    [kind, late, minCount, posts]);

  async function run(action: () => Promise<unknown>, what: string) {
    setBusy(true); setError(null);
    try { await action(); } catch (e) {
      setError(`Не вдалося ${what}: ${(e as Error).message}`);
      setBusy(false);
    }
  }

  return (
    <form className="catcher-form" onSubmit={e => { e.preventDefault(); if (valid) void run(() => onSave(input), 'зберегти'); }}>
      <div className="catcher-fields">
        <label className="field">Тип
          <select value={kind} onChange={e => setKind(e.target.value as CatcherKind)}>
            {(Object.keys(KIND_LABEL) as CatcherKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
        <label className="field grow">Що ловити
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder={HELP[kind].placeholder} maxLength={CATCHER_QUERY_MAX} autoFocus aria-describedby="catcher-hint" />
        </label>
        {kind === 'context' && (
          <label className="field narrow">Згадувань &gt;
            <input type="number" min={0} max={CATCHER_COUNT_MAX} step={1} value={minCount}
              onChange={e => setMinCount(Math.min(Math.max(Math.trunc(Number(e.target.value)) || 0, 0), CATCHER_COUNT_MAX))} />
          </label>
        )}
        <label className="field">Назва
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Як в умові" maxLength={meta.limits.dashboardNameMax} />
        </label>
      </div>
      <p className="muted small" id="catcher-hint">{HELP[kind].hint}</p>
      <div className="row wrap catcher-colors">
        <label className="row">Колір пульсування <input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>
        <label className="row"><input type="checkbox" checked={background !== null} onChange={e => setBackground(e.target.checked ? DEFAULT_BACKGROUND : null)} /> Свій фон, коли тему вибрано</label>
        {background !== null && <input type="color" value={background} onChange={e => setBackground(e.target.value)} aria-label="Колір фону" />}
      </div>
      <p className="small" role="status">
        {!preview ? <span className="muted">{query.trim() ? 'В умові немає жодного слова.' : 'Введіть умову — тут буде видно, що вона спіймає.'}</span>
          : preview.posts.length ? <>{period}: дописів <b>{preview.posts.length}</b> ({fmtShare(preview.share)}), збігів <b>{preview.matches}</b>. Форми: {preview.forms.slice(0, 8).join(', ')}</>
            : preview.mentions ? <>{period}: згадувань {preview.mentions}, поріг «більше ніж {minCount}» не перевищено.</>
              : <>{period}: нічого не знайдено.</>}
      </p>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="row">
        <button className="btn primary" disabled={busy || !valid}>Зберегти</button>
        {source && <button type="button" className="btn danger" disabled={busy} onClick={() => void run(onDelete, 'видалити')}>Видалити</button>}
        <button type="button" className="btn" onClick={onCancel}>Скасувати</button>
      </div>
    </form>
  );
}
