// Клієнт API. Імпортуємо з @news/core лише типи, щоб у браузер не потрапив серверний код.
import type { Dashboard, Post, Provider, ProviderStatusLike, RelatedPost } from './types';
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

export type ApiProvider = Provider & { icon: string; status: ProviderStatusLike | null };
export interface Meta {
  reactions: Record<string, string>;
  places: { id: string; name: string; lat: number; lon: number }[];
  relatedWindowHours: number;
  limits: { dashboardNameMax: number; dashboardMaxProviders: number; postsMaxLimit: number };
}
export interface DashboardLists { presets: Dashboard[]; mine: Dashboard[]; community: Dashboard[] }
export interface DashboardInput { name: string; providers: string[]; isPublic: boolean; forkedFrom?: string | null }

export const api = {
  providers: () => call<ApiProvider[]>('/api/providers'),
  meta: () => call<Meta>('/api/meta'),
  posts: (providers: string[], limit = clientConfig.postsLimit) => call<Post[]>(`/api/posts?providers=${encodeURIComponent(providers.join(','))}&limit=${limit}`),
  related: (id: string) => call<{ post: Post; related: RelatedPost[] }>(`/api/posts/${id}/related`),
  dashboards: () => call<DashboardLists>('/api/dashboards'),
  dashboard: (id: string) => call<Dashboard>(`/api/dashboards/${encodeURIComponent(id)}`),
  createDashboard: (d: DashboardInput) => call<Dashboard>('/api/dashboards', { method: 'POST', body: JSON.stringify(d) }),
  updateDashboard: (id: string, d: DashboardInput) => call<Dashboard>(`/api/dashboards/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(d) }),
  deleteDashboard: (id: string) => call<void>(`/api/dashboards/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  streamUrl: (providers: string[]) => `${API_URL}/api/stream?providers=${encodeURIComponent(providers.join(','))}`,
};
