'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { STARS, count, starsPoints } from '@/lib/ratings';
import type { Dashboard } from '@/lib/types';

const starsLabel = (n: number) => `${count(n, 'зірочка', 'зірочки', 'зірочок')} = ${starsPoints(n)}`;

/** Моя оцінка чужого публічного дашборда: від 0 до 5 зірочок. Після копіювання — завжди 5, змінити не можна. */
export function StarRating({ dashboard, onRated }: { dashboard: Dashboard; onRated: (d: Dashboard) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = dashboard.rating?.mine ?? null;

  if (mine?.copied) {
    return (
      <span className="rate">
        <span className="stars" role="img" aria-label="5 зірочок з 5">{STARS.map(n => <span key={n} className="star on">★</span>)}</span>
        <span className="muted small">скопійовано — 1 бал</span>
      </span>
    );
  }

  async function rate(stars: number) {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      onRated(await api.rateDashboard(dashboard.id, stars));
    } catch (e) {
      setError(`Не вдалося оцінити: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const shown = hover ?? mine?.stars ?? 0;
  const button = (n: number, className: string, text: string) => (
    <button key={n} type="button" className={className} aria-pressed={mine?.stars === n} aria-label={starsLabel(n)} title={starsLabel(n)}
      onClick={() => rate(n)} onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(n); }}>{text}</button>
  );
  return (
    <span className="rate">
      <span className="stars" role="group" aria-label={`Оцінити «${dashboard.name}»`} aria-busy={busy} onPointerLeave={() => setHover(null)}>
        {button(0, 'star zero', '0')}
        {STARS.map(n => button(n, `star ${n <= shown ? 'on' : ''}`, '★'))}
      </span>
      {error
        ? <span className="err small" role="alert">{error}</span>
        : <span className="muted small" role="status">{mine ? `ваша оцінка: ${starsPoints(mine.stars)}` : 'ви ще не оцінили'}</span>}
    </span>
  );
}
