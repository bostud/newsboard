import { wordBases } from './catchers';
import { plainText } from './text';
import type { Topic, TopicKind } from './topics';

// Пошук зв’язків персон за ключовими словами і підпис ребра. Окремо від person-links.ts: без довідників, тож годиться й для браузера.

/** Текст, у якому шукають ключові слова: основи всіх слів тем, заголовка й опису — « основа основа … » */
export function linkSearchText(p: { topics: Pick<Topic, 'name'>[]; title: string; summary: string }): string {
  const words = plainText([...p.topics.map(t => t.name), p.title, p.summary].join(' ')).trim().split(' ').filter(Boolean);
  return ` ${[...new Set(words.flatMap(wordBases))].join(' ')} `;
}

/**
 * Умова пошуку для linkSearchText: у тексті має бути кожне слово запиту — хоч один із його варіантів.
 * Довга основа збігається з початком слова («ракет» — і «ракетний»), коротка — лише з цілим («мир» — не «Мирослав»).
 */
export const linkSearchTerms = (q: string): string[][] =>
  plainText(q).trim().split(' ').filter(Boolean).map(w => wordBases(w).map(b => (b.length >= 4 ? ` ${b}` : ` ${b} `)));

export const matchesLinkSearch = (text: string, terms: string[][]) => terms.every(any => any.some(t => text.includes(t)));

/** Чи відповідає тема хоч одному слову запиту: такі теми на ребрі показуємо першими */
export const topicMatches = (t: Pick<Topic, 'name'>, terms: string[][]) => {
  const text = linkSearchText({ topics: [t], title: '', summary: '' });
  return terms.some(any => any.some(x => text.includes(x)));
};

export interface LinkLabel {
  /** Події і сфери діяльності */
  themes: string[];
  /** Іменники */
  nouns: string[];
  /** Організації, компанії, країни й місця */
  context: string[];
}
const GROUP: Record<TopicKind, keyof LinkLabel> = { event: 'themes', activity: 'themes', noun: 'nouns', org: 'context', country: 'context', place: 'context' };

/** Теми ребра за групами; порядок (частіші першими) зберігається, а ті, що відповідають пошуку, — попереду. */
export function linkLabel(topics: Topic[], terms: string[][] = []): LinkLabel {
  const out: LinkLabel = { themes: [], nouns: [], context: [] };
  const hit = terms.length ? topics.filter(t => topicMatches(t, terms)) : [];
  for (const t of [...hit, ...topics.filter(t => !hit.includes(t))]) out[GROUP[t.kind]].push(t.name);
  return out;
}
