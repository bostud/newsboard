// Клієнт API. Імпортуємо з @news/core лише типи, щоб у браузер не потрапив серверний код.
import type { OriginTrace } from '@news/core/origin';
import type { PostSpread } from '@news/core/spread';
import type { ProviderAffinity } from '@news/core/tree';
import type { Catcher, CatcherInput, Dashboard, LinkedPost, PersonCount, PersonGraph, Post, PostGraph, Provider, ProviderRating, ProviderStatusLike, RelatedPost } from './types';
import { clientConfig } from './config';

export const API_URL = clientConfig.apiUrl;

/** Анонімний токен власника: до появи акаунтів дашборди прив'язані до пристрою. */
export function ownerToken(): string {
  let t = localStorage.getItem('ownerToken');
  if (!t) { t = crypto.randomUUID(); localStorage.setItem('ownerToken', t); }
  return t;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'x-owner-token': ownerToken(), ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** active — чи збираються дані: провайдера додано хоча б до одного дашборда */
export type ApiProvider = Provider & { icon: string; active: boolean; status: ProviderStatusLike | null };
export interface Meta {
  reactions: Record<string, string>;
  places: { id: string; name: string; lat: number; lon: number }[];
  relatedWindowHours: number;
  limits: { dashboardNameMax: number; dashboardMaxProviders: number; catchersMax: number; postsMaxLimit: number; postsMultiRangeMinutes: number; /** Історія зв’язків персон, днів; 0 — без обмеження */ personLinksDays: number };
}
export interface DashboardLists { presets: Dashboard[]; mine: Dashboard[]; community: Dashboard[] }
export interface DashboardInput { name: string; providers: string[]; isPublic: boolean; forkedFrom?: string | null }

/** Вибірка зв’язків персон: джерела, період, ключові слова на ребрах, персона (id), тема (id) */
export interface PersonFilter { providers: string[]; since?: string; until?: string; q?: string; person?: string; topic?: string }
const personQuery = ({ providers, ...rest }: PersonFilter, extra: Record<string, string | number | undefined>) => {
  const qs = new URLSearchParams({ providers: providers.join(',') });
  for (const [k, v] of Object.entries({ ...rest, ...extra })) if (v !== undefined && v !== '') qs.set(k, String(v));
  return qs;
};

export const api = {
  providers: () => call<ApiProvider[]>('/api/providers'),
  meta: () => call<Meta>('/api/meta'),
  /** since — лише пости від цього часу (довше за limits.postsMultiRangeMinutes — лише для одного джерела); q — пошук */
  posts: (providers: string[], { limit = clientConfig.postsLimit, since, q }: { limit?: number; since?: string; q?: string } = {}) => {
    const qs = new URLSearchParams({ providers: providers.join(','), limit: String(limit) });
    if (since) qs.set('since', since);
    if (q) qs.set('q', q);
    return call<Post[]>(`/api/posts?${qs}`);
  },
  /** Усі пости за останні hours годин (до 48); truncated — показано не всі */
  recent: (providers: string[], hours: number) =>
    call<{ posts: Post[]; truncated: boolean }>(`/api/recent?providers=${encodeURIComponent(providers.join(','))}&hours=${hours}`),
  related: (id: string) => call<{ post: Post; related: RelatedPost[] }>(`/api/posts/${id}/related`),
  /** Граф навколо поста: лише дописи providers, опубліковані за [since, until] (сам пост — завжди); min — поріг схожості */
  postGraph: (id: string, { min, providers, since, until }: { min?: number; providers?: string[]; since?: string; until?: string } = {}) => {
    const qs = new URLSearchParams();
    if (min !== undefined) qs.set('min', String(min));
    if (providers) qs.set('providers', providers.join(','));
    if (since) qs.set('since', since);
    if (until) qs.set('until', until);
    return call<PostGraph & { center: string }>(`/api/posts/${encodeURIComponent(id)}/graph?${qs}`);
  },
  /** Близькість джерел за період: зведення зв’язків між дописами кожної пари */
  providerAffinity: (providers: string[], since: string, until: string, min?: number) => {
    const qs = new URLSearchParams({ providers: providers.join(','), since, until });
    if (min !== undefined) qs.set('min', String(min));
    return call<ProviderAffinity>(`/api/graph/providers?${qs}`);
  },
  /** min — поріг схожості тієї самої історії (типово на сервері STORY_MIN_SCORE) */
  origin: (id: string, min?: number) => call<OriginTrace>(`/api/posts/${encodeURIComponent(id)}/origin${min === undefined ? '' : `?min=${min}`}`),
  spread: (id: string, min?: number) => call<PostSpread>(`/api/posts/${encodeURIComponent(id)}/spread${min === undefined ? '' : `?min=${min}`}`),
  /** Скільки дописів у поширенні кожного поста (від оригіналу до останнього); не більше 100 id за раз */
  spreadSizes: (ids: string[], min?: number) =>
    call<{ sizes: Record<string, number> }>(`/api/spread/sizes?ids=${encodeURIComponent(ids.join(','))}${min === undefined ? '' : `&min=${min}`}`),
  /** Персони зі зв’язками за початком імені, найзгадуваніші першими */
  persons: (f: PersonFilter, name: string) => call<PersonCount[]>(`/api/persons?${personQuery(f, { name })}`),
  /** Граф зв’язків персон; з person — від неї. limit — найбільше вершин */
  personGraph: (f: PersonFilter, limit: number) => call<PersonGraph & { truncated: boolean }>(`/api/persons/graph?${personQuery(f, { limit })}`),
  /** Те саме з усіма темами кожного ребра; ключові слова не відсіюють, а позначають ребра (marked), що мають їх в описі */
  personReasons: ({ q, ...f }: PersonFilter, limit: number) =>
    call<PersonGraph & { truncated: boolean }>(`/api/persons/graph?${personQuery(f, { limit, topics: 'all', mark: q })}`),
  /** Історія: дописи, що пов’язують персон; person + other — лише спільні дописи цих двох */
  personLinks: (f: PersonFilter, limit: number, other?: string) =>
    call<{ posts: LinkedPost[]; truncated: boolean }>(`/api/persons/links?${personQuery(f, { other, limit })}`),
  dashboards: () => call<DashboardLists>('/api/dashboards'),
  dashboard: (id: string) => call<Dashboard>(`/api/dashboards/${encodeURIComponent(id)}`),
  createDashboard: (d: DashboardInput) => call<Dashboard>('/api/dashboards', { method: 'POST', body: JSON.stringify(d) }),
  updateDashboard: (id: string, d: DashboardInput) => call<Dashboard>(`/api/dashboards/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(d) }),
  deleteDashboard: (id: string) => call<void>(`/api/dashboards/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Рейтинги: найвищий першим; author — лише публічні дашборди цього автора */
  dashboardRatings: (author?: string) => call<Dashboard[]>(`/api/ratings/dashboards${author ? `?author=${encodeURIComponent(author)}` : ''}`),
  providerRatings: () => call<ProviderRating[]>('/api/ratings/providers'),
  /** Оцінка чужого публічного дашборда: 0–5 зірочок */
  rateDashboard: (id: string, stars: number) => call<Dashboard>(`/api/dashboards/${encodeURIComponent(id)}/rating`, { method: 'PUT', body: JSON.stringify({ stars }) }),
  /** Персональні ловці дашборда: лише свої */
  catchers: (dashboardId: string) => call<Catcher[]>(`/api/dashboards/${encodeURIComponent(dashboardId)}/catchers`),
  createCatcher: (dashboardId: string, c: CatcherInput) =>
    call<Catcher>(`/api/dashboards/${encodeURIComponent(dashboardId)}/catchers`, { method: 'POST', body: JSON.stringify(c) }),
  updateCatcher: (id: string, c: CatcherInput) => call<Catcher>(`/api/catchers/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(c) }),
  deleteCatcher: (id: string) => call<void>(`/api/catchers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  streamUrl: (providers: string[]) => `${API_URL}/api/stream?providers=${encodeURIComponent(providers.join(','))}`,
};
