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
  /** Публічний ідентифікатор того, хто створив: однаковий у всіх його дашбордах; null — готовий дашборд */
  authorId: string | null;
  /** null — готовий дашборд: їх не оцінюють */
  rating: DashboardRating | null;
}

/** Рейтинг дашборда: сума балів користувачів. Один користувач дає від 0 до 1 бала: 0–5 зірочок, крок 0,2 */
export interface DashboardRating {
  points: number;
  /** Скільки користувачів оцінили (разом із тими, хто скопіював) */
  votes: number;
  copies: number;
  /** Моя оцінка; copied — я скопіював дашборд, тож це завжди 5 зірочок; null — ще не оцінено */
  mine: { stars: number; copied: boolean } | null;
}

/** Рейтинг провайдера: 1 бал за кожного користувача, який додав його хоча б до одного свого дашборда */
export interface ProviderRating {
  id: string;
  points: number;
  /** У скількох дашбордах користувачів (публічних і приватних) */
  dashboards: number;
}

/** Як ловець шукає: патерн із «*» і «|», послідовність слів або згадування чогось понад поріг */
export type CatcherKind = 'pattern' | 'phrase' | 'context';

export interface CatcherInput {
  name: string;
  kind: CatcherKind;
  query: string;
  /** Ловець спрацьовує, коли згадувань за вибраний період більше за це число; для патерна і послідовності слів — 0 */
  minCount: number;
  /** Колір вершини і її пульсування на графі, #rrggbb */
  color: string;
  /** Фон графа і списку дописів, коли ловця вибрано, #rrggbb; null — звичайний */
  background: string | null;
}

/** Персональний ловець дашборда: його бачить лише той, хто створив */
export interface Catcher extends CatcherInput {
  id: string;
  dashboardId: string;
  createdAt: string;
}
