// Налаштування клієнта. NEXT_PUBLIC_* підставляються під час збірки (next build);
// кожну треба читати буквально як process.env.NEXT_PUBLIC_..., інакше Next.js її не вбудує.
// Усі необов'язкові: без них діють типові значення.

const num = (raw: string | undefined, def: number) => {
  const n = Number(raw);
  return raw && Number.isFinite(n) && n > 0 ? n : def;
};

function center(raw: string | undefined): [number, number] {
  const [lat, lon] = (raw ?? '').split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lon) && raw ? [lat, lon] : [49, 31];
}

export const clientConfig = {
  /** Адреса API. Порожній рядок — той самий origin (/api/...), як на VPS за Traefik; не задано — локальний API */
  apiUrl: (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, ''),
  postsLimit: num(process.env.NEXT_PUBLIC_POSTS_LIMIT, 300),
  relatedRefreshMs: num(process.env.NEXT_PUBLIC_RELATED_REFRESH_SECONDS, 30) * 1000,
  columnPostsLimit: num(process.env.NEXT_PUBLIC_COLUMN_POSTS_LIMIT, 40),
  graph: {
    /** Скільки останніх постів брати в граф дашборда */
    postsLimit: num(process.env.NEXT_PUBLIC_GRAPH_POSTS_LIMIT, 300),
    /** Типовий крок оновлення кольорів вузлів, с (користувач може змінити у вигляді) */
    tickSeconds: num(process.env.NEXT_PUBLIC_GRAPH_TICK_SECONDS, 10),
    /** Типовий діапазон кольорової шкали графа дашборда, хв: 1, 5, 15, 30, 60 або 360 */
    rangeMinutes: num(process.env.NEXT_PUBLIC_GRAPH_RANGE_MINUTES, 360),
  },
  map: {
    tilesUrl: process.env.NEXT_PUBLIC_MAP_TILES_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: process.env.NEXT_PUBLIC_MAP_ATTRIBUTION || '&copy; OpenStreetMap',
    center: center(process.env.NEXT_PUBLIC_MAP_CENTER),
    zoom: num(process.env.NEXT_PUBLIC_MAP_ZOOM, 4),
  },
};
