export type Lang = 'uk' | 'en' | 'ru' | string;

export interface Provider {
  id: string;
  name: string;
  /** Адреса RSS / Atom / RDF стрічки */
  url: string;
  site: string;
  /** Адреса іконки, якщо на сайті немає /favicon.ico */
  icon?: string;
  /** Опитувати не частіше, ніж раз на стільки хвилин (якщо це довше за POLL_MINUTES) */
  pollMinutes?: number;
  lang: Lang;
  country: string;
  kind: 'rss';
}

export interface Post {
  id: string;
  providerId: string;
  title: string;
  summary: string;
  url: string;
  publishedAt: string; // ISO
  ingestedAt: string; // ISO
  lang: Lang;
  categories: string[];
  locations: string[];
}

export type ReactionType = 'repeat' | 'retell' | 'distortion' | 'refute' | 'reaction' | 'similar';

export interface RelatedPost {
  post: Post;
  score: number;
  delayMinutes: number;
  reaction: ReactionType;
}

/** Зв’язок двох споріднених постів різних джерел; source — раніший пост. */
export interface PostLink {
  source: string;
  target: string;
  score: number;
  reaction: ReactionType;
}

/**
 * Зв’язок, як його зберігає воркер: пара споріднених постів (і того самого джерела), source — раніший.
 * Тип реакції не зберігається: його визначають під час читання з текстів обох постів і схожості.
 */
export interface ScoredLink {
  source: string;
  target: string;
  score: number;
  sameProvider: boolean;
}

/** Граф зв’язків: пости (найновіші першими) і споріднення між ними. */
export interface PostGraph {
  posts: Post[];
  links: PostLink[];
}

export interface Place {
  id: string;
  name: string;
  lat: number;
  lon: number;
  keys: string[];
  exact?: boolean;
}

export interface Dashboard {
  id: string;
  name: string;
  providers: string[];
  isPublic: boolean;
  isPreset: boolean;
  forkedFrom: string | null;
  createdAt: string;
  mine?: boolean;
}
