'use client';
// Зв’язки персон: вибірка (період або дата, джерело, ключові слова, персона), її завантаження й підписи ребер.
import { useEffect, useMemo, useState } from 'react';
import { linkLabel, linkSearchTerms, type LinkLabel } from '@news/core/link-search';
import type { PersonFilter } from './api';
import { fmtTime } from './data';
import type { PersonLink, Topic } from './types';

const DAY = 86_400_000;
/** Граф перечитується раз на хвилину: воркер додає зв’язки з кожним новим дописом */
const REFRESH_MS = 60_000;

/** Періоди вибору, днів: коротші за всю історію і вона сама (0 — без обмеження) */
export const periodDays = (retention: number) => [1, 3, 7, 14, 30, 90, 365].filter(d => !retention || d < retention).concat(retention || 0);

/** Місцева дата для <input type="date"> */
export const dayInput = (ms: number) => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

/** Межі місцевої доби «2026-12-30» */
export function dayRange(day: string): { since: string; until: string } {
  const start = new Date(`${day}T00:00:00`), end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { since: start.toISOString(), until: new Date(end.getTime() - 1).toISOString() };
}

export interface Selection { providers: string[]; days: number; day: string; q: string; person?: string; topic?: string }
const toFilter = ({ providers, days, day, q, person, topic }: Selection): PersonFilter => ({
  providers, q, person, topic, ...(day ? dayRange(day) : days ? { since: new Date(Date.now() - days * DAY).toISOString() } : {}),
});

/** Дані вибірки; поки вантажиться нова, на екрані лишається попередня (stale). get має бути сталою функцією. */
export function useSelection<T>(selection: Selection, get: (f: PersonFilter) => Promise<T>) {
  const key = JSON.stringify(selection);
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick(n => n + 1), REFRESH_MS); return () => clearInterval(t); }, []);
  const [state, setState] = useState<{ key: string; get: unknown; data: T } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    get(toFilter(JSON.parse(key) as Selection))
      .then(data => { if (alive) { setState({ key, get, data }); setError(null); } })
      .catch(e => alive && setError(String((e as Error).message || e)));
    return () => { alive = false; };
  }, [key, get, tick]);
  return { data: state?.data ?? null, stale: state !== null && (state.key !== key || state.get !== get), error };
}

/** Значення, що змінюється лише коли його перестали редагувати */
export function useDebounced<T>(value: T, ms = 350): T {
  const [out, setOut] = useState(value);
  useEffect(() => { const t = setTimeout(() => setOut(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return out;
}

const dayMonth = (iso: string) => new Date(iso).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' });
/** За який період персон згадували разом: «30 груд., 09:15–21:40», «28 груд. – 2 січ.» */
export function fmtLinkPeriod(first: string, last: string): string {
  const [a, b] = [dayMonth(first), dayMonth(last)];
  if (a !== b) return `${a} – ${b}`;
  const [from, to] = [fmtTime(first), fmtTime(last)];
  return from === to ? `${a}, ${from}` : `${a}, ${from}–${to}`;
}

const NONE = 'Спільна згадка';
export interface EdgeText extends LinkLabel { /** Головне на ребрі */ title: string; /** Решта: іменники, організації, країни */ rest: string; /** Одне слово чи зворот, де місця мало */ short: string }
export function edgeText(topics: Topic[], terms: string[][]): EdgeText {
  const l = linkLabel(topics, terms);
  const themes = l.themes.slice(0, 2);
  const title = (themes.length ? themes : l.nouns.length ? l.nouns.slice(0, 2) : l.context.slice(0, 2)).join(' · ') || NONE;
  const nouns = themes.length ? l.nouns.slice(0, 4) : l.nouns.slice(2, 6);
  const rest = [...nouns, ...(nouns.length || themes.length ? l.context : l.context.slice(2)).slice(0, 4 - Math.min(nouns.length, 3))].join(', ');
  return { ...l, title, rest, short: l.themes[0] ?? l.nouns[0] ?? l.context[0] ?? NONE };
}

export const useTerms = (q: string) => useMemo(() => linkSearchTerms(q), [q]);
export const linkKey = (l: Pick<PersonLink, 'a' | 'b'>) => `${l.a}|${l.b}`;

/** Ім’я одним рядком, а довше — двома: прізвище окремо */
export function nameLines(name: string, width: number, size: number): string[] {
  const cut = name.lastIndexOf(' ');
  return textWidth(name, size) <= width || cut < 0 ? [fit(name, width, size)] : [fit(name.slice(0, cut), width, size), fit(name.slice(cut + 1), width, size)];
}

/** Наближена ширина тексту в SVG, px */
export const textWidth = (s: string, size: number) => [...s].length * size * 0.56;
export const fit = (s: string, width: number, size: number) => {
  const max = Math.floor(width / (size * 0.56)), chars = [...s];
  return chars.length <= max ? s : `${chars.slice(0, Math.max(1, max - 1)).join('').replace(/[\s,·]+$/, '')}…`;
};
