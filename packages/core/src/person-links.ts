import { wordBases } from './catchers';
import { topicMatches } from './link-search';
import { isNominative, personMentions } from './persons';
import { teamMentions } from './teams';
import { plainText } from './text';
import { topicMentions, type Topic, type TopicKind } from './topics';
import type { Post } from './types';

// Зв’язки персон: вершини графа — персони (у спорті й команди), згадані в одному дописі, а ребро — те, що їх об’єднує:
// теми, організації, країни та іменники цього допису. Воркер зберігає кожну пару разом із темою й оригіналом допису.

export type PersonKind = 'person' | 'team';
export interface LinkedPerson { id: string; name: string; kind: PersonKind }
/** Пара персон; a.id < b.id, тож кожна пара має один запис */
export interface PersonPair { a: LinkedPerson; b: LinkedPerson }

/** Допис, що пов’язує персон. Зберігається довше за сам пост, тому містить усе потрібне, щоб показати оригінал. */
export interface LinkedPost {
  id: string;
  providerId: string;
  title: string;
  summary: string;
  url: string;
  lang: string;
  publishedAt: string;
  /** Що об’єднує персон, головна тема — перша */
  topics: Topic[];
  pairs: PersonPair[];
}

/** Тема допису, у якому жодної не розпізнано */
export const NO_TOPIC = 'Спільна згадка';
export const mainTopic = (topics: Topic[]) => topics[0]?.name ?? NO_TOPIC;

/** Перелік імен (полонені, загиблі, склад команди) дав би сотні пар: беремо перших */
export const PERSONS_PER_POST = 8;

/** Пари персон допису і теми, які їх об’єднують; null — згадано менше двох персон. */
export function linkPersons(p: Post): LinkedPost | null {
  const text = `${p.title}. ${p.summary}`;
  const people = personMentions(text);
  const teams = teamMentions(text, name => personMentions(name).length > 0);
  const all: LinkedPerson[] = [
    ...people.map(({ id, name }): LinkedPerson => ({ id, name, kind: 'person' })),
    ...teams.map(({ id, name }): LinkedPerson => ({ id, name, kind: 'team' })),
  ].slice(0, PERSONS_PER_POST);
  if (all.length < 2) return null;
  const sorted = [...all].sort((x, y) => (x.id < y.id ? -1 : 1));
  return {
    id: p.id, providerId: p.providerId, title: p.title, summary: p.summary, url: p.url, lang: p.lang, publishedAt: p.publishedAt,
    topics: topicMentions(p.title, p.summary, { categories: p.categories, lang: p.lang, people: people.map(m => m.name), teams: teams.map(m => m.name) }),
    pairs: sorted.flatMap((a, i) => sorted.slice(i + 1).map(b => ({ a, b }))),
  };
}

// ---------- Пошук персони ----------

/** Персона вибірки під одним зі своїх записів («Андрій Коваль», «Андрія Коваля») */
export interface PersonCount extends LinkedPerson { posts: number }

/** Персони за початком імені чи прізвища, у будь-якому відмінку, українською чи англійською; найзгадуваніші першими. */
export function findPersons(rows: PersonCount[], name: string, limit: number): PersonCount[] {
  const words = plainText(name).trim().split(' ').filter(Boolean);
  // «Trump» → «Дональд Трамп»: особу з довідника впізнаємо за прізвищем обома мовами
  const known = new Set(personMentions(name.replace(/\p{L}+/gu, w => w.charAt(0).toUpperCase() + w.slice(1))).map(m => m.id));
  const by = new Map<string, { kind: PersonKind; posts: number; names: Map<string, number> }>();
  for (const r of rows) {
    const cur = by.get(r.id) ?? { kind: r.kind, posts: 0, names: new Map<string, number>() };
    cur.posts += r.posts;
    cur.names.set(r.name, (cur.names.get(r.name) ?? 0) + r.posts);
    by.set(r.id, cur);
  }
  return [...by]
    .filter(([id, p]) => {
      if (known.has(id)) return true;
      const text = plainText([...p.names.keys(), id].join(' '));
      return words.every(w => [w, ...wordBases(w)].some(b => text.includes(` ${b}`)));
    })
    .sort(([x, a], [y, b]) => b.posts - a.posts || x.localeCompare(y)).slice(0, limit)
    .map(([id, p]) => ({ id, name: bestName(p.names), kind: p.kind, posts: p.posts }));
}

// ---------- Граф ----------

export interface TopicCount extends Topic { posts: number }
export interface PersonNode extends LinkedPerson {
  posts: number;
  /** Скільки в персони зв’язків за період, разом із непоказаними */
  links: number;
}
export interface PersonLink {
  a: string;
  b: string;
  posts: number;
  /** За який період персон згадували разом: перший і останній допис, ISO */
  first: string;
  last: string;
  /** Що їх об’єднує, найчастіше — перше */
  topics: TopicCount[];
  /** Опис ребра (усі його теми) містить ключові слова mark */
  marked?: boolean;
}
export interface PersonGraph {
  /** Найзгадуваніші першими; center — завжди перший */
  persons: PersonNode[];
  links: PersonLink[];
  /** Найчастіші теми всіх дописів вибірки */
  topics: TopicCount[];
  /** Скільки всього у вибірці, разом із непоказаним */
  total: { posts: number; persons: number; links: number };
  /** Скільки всього ребер із ключовими словами в описі; лише коли задано mark */
  marked?: number;
}
export interface PersonGraphOptions {
  center?: string | null;
  maxPersons?: number;
  maxLinks?: number;
  /** Усі теми кожного ребра, а не лише найчастіші */
  allTopics?: boolean;
  /** Ключові слова (linkSearchTerms): ребра, в описі яких є кожне з них, позначено, а ті, що не вмістилися, додано; решта лишається */
  mark?: string[][];
}

const LINK_TOPICS = 12, TOP_TOPICS = 24;
const KIND_ORDER: TopicKind[] = ['event', 'activity', 'org', 'noun', 'place', 'country'];

class TopicCounter {
  private by = new Map<string, TopicCount>();
  add(topics: Topic[]) {
    for (const t of topics) {
      const cur = this.by.get(t.id);
      if (cur) cur.posts++; else this.by.set(t.id, { id: t.id, name: t.name, kind: t.kind, posts: 1 });
    }
  }
  has(test: (t: Topic) => boolean) { return [...this.by.values()].some(test); }
  top(n: number) {
    return [...this.by.values()]
      .sort((a, b) => b.posts - a.posts || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || Number(a.name.startsWith('«')) - Number(b.name.startsWith('«')) || a.name.localeCompare(b.name, 'uk')).slice(0, n);
  }
}

/** Ім’я з кількох записів: називний відмінок переважає частоту. */
export function bestName(names: ReadonlyMap<string, number>): string {
  if (names.size === 1) return names.keys().next().value!;
  return [...names].map(([name, n]) => ({ name, n, sure: isNominative(name) }))
    .sort((a, b) => Number(b.sure) - Number(a.sure) || b.n - a.n || a.name.length - b.name.length || a.name.localeCompare(b.name))[0].name;
}

/** Зводить дописи в граф: пара персон — одне ребро з темами і періодом усіх їхніх спільних дописів. */
export function personGraph(posts: LinkedPost[], { center = null, maxPersons = 60, maxLinks = 150, allTopics = false, mark = [] }: PersonGraphOptions = {}): PersonGraph {
  const people = new Map<string, { kind: PersonKind; names: Map<string, number>; posts: number; links: number }>();
  const links = new Map<string, Omit<PersonLink, 'topics'> & { counter: TopicCounter }>();
  const topics = new TopicCounter();
  for (const p of posts) {
    topics.add(p.topics);
    for (const x of new Map(p.pairs.flatMap(({ a, b }) => [[a.id, a], [b.id, b]] as const)).values()) {
      const cur = people.get(x.id) ?? { kind: x.kind, names: new Map<string, number>(), posts: 0, links: 0 };
      cur.posts++;
      cur.names.set(x.name, (cur.names.get(x.name) ?? 0) + 1);
      people.set(x.id, cur);
    }
    for (const { a, b } of p.pairs) {
      const key = `${a.id}|${b.id}`;
      let l = links.get(key);
      if (!l) {
        links.set(key, l = { a: a.id, b: b.id, posts: 0, first: p.publishedAt, last: p.publishedAt, counter: new TopicCounter() });
        people.get(a.id)!.links++; people.get(b.id)!.links++;
      }
      l.posts++;
      if (p.publishedAt < l.first) l.first = p.publishedAt;
      if (p.publishedAt > l.last) l.last = p.publishedAt;
      l.counter.add(p.topics);
    }
  }

  // слово запиту → чи є воно в темі; ті самі теми повторюються на багатьох ребрах
  const seen = mark.map(() => new Map<string, boolean>());
  const inTopic = (t: Topic, word: number) => {
    let hit = seen[word].get(t.id);
    if (hit === undefined) seen[word].set(t.id, hit = topicMatches(t, [mark[word]]));
    return hit;
  };
  const marked = new Set(mark.length ? [...links.values()].filter(l => mark.every((_, i) => l.counter.has(t => inTopic(t, i)))) : []);

  const strongest = [...links.values()].sort((x, y) => y.posts - x.posts || y.last.localeCompare(x.last) || `${x.a}|${x.b}`.localeCompare(`${y.a}|${y.b}`));
  const own = (l: { a: string; b: string }) => l.a === center || l.b === center;
  const shown = new Set<string>(center && people.has(center) ? [center] : []);
  const kept = new Set<(typeof strongest)[number]>();
  const take = (list: typeof strongest, persons: number, max: number) => {
    for (const l of list) {
      if (kept.size >= max) return;
      const fresh = [l.a, l.b].filter(id => !shown.has(id));
      if (shown.size + fresh.length > persons) continue;
      fresh.forEach(id => shown.add(id));
      kept.add(l);
    }
  };
  // спершу зв’язки самої персони, далі — найсильніші, доки є місце для нових вершин
  take([...strongest.filter(own), ...strongest.filter(l => !own(l))], maxPersons, maxLinks);
  // позначені, яким місця не вистачило, — понад обмеження (до половини): граф лишається тим самим, а збіги видно
  take(strongest.filter(l => marked.has(l)), maxPersons + Math.ceil(maxPersons / 2), kept.size + Math.ceil(maxLinks / 2));
  const used = new Set([...kept].flatMap(l => [l.a, l.b]));

  return {
    persons: [...used].map((id): PersonNode => { const p = people.get(id)!; return { id, name: bestName(p.names), kind: p.kind, posts: p.posts, links: p.links }; })
      .sort((x, y) => Number(y.id === center) - Number(x.id === center) || y.posts - x.posts || x.id.localeCompare(y.id)),
    links: [...kept].map((l): PersonLink => {
      const { counter, ...rest } = l;
      return { ...rest, topics: counter.top(allTopics ? Infinity : LINK_TOPICS), ...(mark.length && { marked: marked.has(l) }) };
    }),
    topics: topics.top(TOP_TOPICS),
    total: { posts: posts.length, persons: people.size, links: links.size },
    ...(mark.length && { marked: marked.size }),
  };
}
