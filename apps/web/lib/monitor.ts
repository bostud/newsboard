'use client';
// Персональний моніторинг: ловці дашборда і що вони спіймали серед дописів періоду. Збіги рахуються тут, у браузері.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { catcherMentions, catchPosts, type Catch } from '@news/core/catchers';
import type { Mention } from '@news/core/groups';
import { api } from './api';
import type { Catcher, CatcherInput, CatcherKind, Post } from './types';

export const KIND_LABEL: Record<CatcherKind, string> = { pattern: 'Патерн', phrase: 'Послідовність слів', context: 'Контекстний фільтр' };

export interface Monitor {
  catchers: Catcher[];
  /** Ловці й спіймане ними, у порядку створення ловців */
  catches: Catch[];
  mentionsOf: (p: Post) => Mention[];
  state: 'loading' | 'ready' | 'failed';
  /** Створює ловця або зберігає зміни наявного (id) */
  save: (input: CatcherInput, id?: string) => Promise<Catcher>;
  remove: (id: string) => Promise<void>;
}

/** enabled — вкладку відкрито: поки ні, ловці не завантажуються і нічого не рахується. */
export function useMonitor(dashboardId: string, enabled: boolean, posts: Post[]): Monitor {
  const [catchers, setCatchers] = useState<Catcher[]>([]);
  const [state, setState] = useState<Monitor['state']>('loading');
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api.catchers(dashboardId)
      .then(list => { if (alive) { setCatchers(list); setState('ready'); } })
      .catch(() => alive && setState('failed'));
    return () => { alive = false; };
  }, [dashboardId, enabled]);

  const catches = useMemo(() => (enabled ? catchers.map(c => catchPosts(c, posts)) : []), [enabled, catchers, posts]);
  const mentionsOf = useMemo(() => {
    const byPost = catcherMentions(catches);
    return (p: Post) => byPost.get(p.id) ?? [];
  }, [catches]);

  const save = useCallback(async (input: CatcherInput, id?: string) => {
    const saved = id ? await api.updateCatcher(id, input) : await api.createCatcher(dashboardId, input);
    setCatchers(list => (id ? list.map(c => (c.id === id ? saved : c)) : [...list, saved]));
    return saved;
  }, [dashboardId]);
  const remove = useCallback(async (id: string) => {
    await api.deleteCatcher(id);
    setCatchers(list => list.filter(c => c.id !== id));
  }, []);

  return { catchers, catches, mentionsOf, state, save, remove };
}

/** Темний чи світлий текст читається на цьому фоні (#rrggbb), за відносною яскравістю WCAG */
export function readableOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#1b1f24' : '#ffffff';
}
