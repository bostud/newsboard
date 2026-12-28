// Пошук провайдерів і пошук у стрічці; останній — як на сервері (/api/posts?q=) — без урахування регістру, будь-який апостроф збігається з будь-яким.
import { countryName, LANGS } from './data';
import type { Post, Provider } from './types';

const APOSTROPHES = /['’ʼ`]/g;

export function textMatcher(q: string): (p: Post) => boolean {
  const needle = q.trim();
  if (!needle) return () => true;
  const re = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(APOSTROPHES, "['’ʼ`]"), 'iu');
  return p => re.test(p.title) || re.test(p.summary);
}

/** Провайдер за назвою, адресою сайту, мовою або країною; кілька слів мають збігтися всі. */
export function providerMatcher(q: string): (p: Provider) => boolean {
  const words = q.toLowerCase().replace(APOSTROPHES, "'").split(/\s+/).filter(Boolean);
  if (!words.length) return () => true;
  return p => {
    const site = p.site.replace(/^https?:\/\/(www\.)?/, '');
    const text = [p.name, site, LANGS[p.lang] ?? p.lang, countryName(p.country)].join('\n').toLowerCase().replace(APOSTROPHES, "'");
    return words.every(w => text.includes(w));
  };
}
