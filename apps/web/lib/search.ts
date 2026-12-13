// Пошук у стрічці: як на сервері (/api/posts?q=) — без урахування регістру, будь-який апостроф збігається з будь-яким.
import type { Post } from './types';

const APOSTROPHES = /['’ʼ`]/g;

export function textMatcher(q: string): (p: Post) => boolean {
  const needle = q.trim();
  if (!needle) return () => true;
  const re = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(APOSTROPHES, "['’ʼ`]"), 'iu');
  return p => re.test(p.title) || re.test(p.summary);
}
