'use client';
import { useCallback, useEffect, useState } from 'react';

/** Поточний час, що оновлюється кожні everyMs мілісекунд. */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/** Стан, що запам’ятовується в localStorage між візитами. */
export function usePref<T extends string | number>(key: string, initial: T, allowed?: readonly T[]): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    const raw = localStorage.getItem(key);
    if (raw === null) return;
    const parsed = (typeof initial === 'number' ? Number(raw) : raw) as T;
    if (!allowed || allowed.includes(parsed)) setValue(parsed);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return [value, (v: T) => { setValue(v); localStorage.setItem(key, String(v)); }];
}

/** Іконки джерел, що не завантажились (у SVG бите зображення інакше показує значок помилки) */
export function useBrokenIcons() {
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  return { isBroken: (id: string) => broken.has(id), markBroken: (id: string) => setBroken(b => (b.has(id) ? b : new Set(b).add(id))) };
}

/** Рейтинг із сервера; load перечитує його, лишаючи на екрані попередній. get має бути сталою функцією */
export function useRating<T>(get: () => Promise<T[]>) {
  const [list, setList] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    get().then(l => { setList(l); setError(null); }).catch(e => setError(String(e.message || e)));
  }, [get]);
  useEffect(load, [load]);
  return { list, error, load };
}
