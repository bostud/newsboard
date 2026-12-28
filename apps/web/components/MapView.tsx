'use client';
// Шар «карта»: місця, згадані в постах; розмір кола — кількість згадок.
// Клік по місцю відкриває вікно з його постами: час, джерело і слова, за якими визначено місце.
// Для обраного поста шукаємо оригінал і найближчий зв’язок (найсхожіший пост): якщо він в іншому місці —
// тонка червона дуга на карті, якщо в цьому самому (або без місця) — таке саме вікно поруч.
// «Відкрити окремо» лишає зв’язаний допис у власному вікні; вікон може бути багато одночасно.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { CircleMarker, LayerGroup, Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { locationMatches } from '@news/core/locations';
import { sharedTerms } from '@news/core/text';
import { ORIGINAL_MAX_SCORE, STORY_MIN_SCORE, type OriginTrace } from '@news/core/origin';
import { findOrigin } from '@/lib/origin';
import { api } from '@/lib/api';
import { fmtDateTime, useData } from '@/lib/data';
import { clientConfig } from '@/lib/config';
import { newestFirst } from '@/lib/graph';
import type { Post, RelatedPost } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';
import { connectionsUrl } from '@/lib/graph';

type Leaflet = typeof import('leaflet');
type LatLon = [number, number];

const ARC_COLOR = '#ef4444';
const MARKER = { color: '#1f3a5f', fillColor: '#4a8fe7', fillOpacity: 0.5, weight: 2 };
const MARKER_ON = { color: '#f59e0b', fillColor: '#fbbf24', fillOpacity: 0.65, weight: 3 };

/** Найближчий зв’язок: найсхожіший пост, за рівності — найближчий у часі. */
const nearestOf = (list: RelatedPost[]) =>
  [...list].sort((a, b) => b.score - a.score || Math.abs(a.delayMinutes) - Math.abs(b.delayMinutes))[0] ?? null;

type Nearest = { postId: string } & ({ state: 'loading' } | { state: 'error' } | { state: 'done'; rel: RelatedPost | null });

/** «Райдуга» між двома точками: квадратична крива, вигнута на північ, на 1/4 довжини відрізка. */
function rainbow([lat0, lon0]: LatLon, [lat1, lon1]: LatLon, segments = 48): LatLon[] {
  const [dy, dx] = [lat1 - lat0, lon1 - lon0];
  const len = Math.hypot(dx, dy) || 1;
  let [ny, nx] = [dx / len, -dy / len];
  if (ny < 0 || (ny === 0 && nx < 0)) [ny, nx] = [-ny, -nx];
  const h = len * 0.25;
  const [cy, cx] = [(lat0 + lat1) / 2 + ny * h, (lon0 + lon1) / 2 + nx * h];
  return Array.from({ length: segments + 1 }, (_, i) => {
    const t = i / segments, u = 1 - t;
    return [u * u * lat0 + 2 * u * t * cy + t * t * lat1, u * u * lon0 + 2 * u * t * cx + t * t * lon1];
  });
}

const fmtDelay = (min: number) => (min === 0 ? 'та сама хвилина' : `${min > 0 ? '+' : '−'}${Math.abs(min)} хв`);

/** Дуга найближчого зв’язку: від місця вікна до місць зв’язаного поста. */
type Arc = { from: string[]; to: string[]; score: number };
type Place = { id: string; name: string; lat: number; lon: number };

interface Windows {
  placeOf: (id: string) => Place | undefined;
  /** Відкрити пост окремим вікном (або показати вже відкрите) */
  detach: (post: Post) => void;
  /** Вікно повідомляє свою дугу (null — прибрати) */
  setArc: (key: string, arc: Arc | null) => void;
  /** Вікно, яке треба показати й підсвітити */
  focus: { key: string; n: number } | null;
  /** Відкрити вкладку «Поширення» для допису */
  spread?: (postId: string) => void;
  /** Граф зв’язків допису (у дашборді); без нього — посилання на окрему сторінку */
  graph?: (postId: string) => void;
}
const WindowsCtx = createContext<Windows>({ placeOf: () => undefined, detach: () => {}, setArc: () => {}, focus: null });

type XY = { x: number; y: number };
const ZERO: XY = { x: 0, y: 0 };
/** Ширина вікна і проміжок між вікнами, px (як у .map-modal) */
const WIN_W = 380, WIN_GAP = 10;
/** Скільки шапки вікна має лишатися в межах карти, щоб його можна було витягнути назад */
const KEEP_VISIBLE = 80;
/** Вікно, на якому клікнули останнім, — нагорі */
let zTop = 1;

/** Початкове місце n-го вікна: ряд зліва направо, далі — наступний ряд трохи нижче. */
function slotOffset(n: number, width: number): XY {
  const cols = Math.max(1, Math.floor((width + WIN_GAP) / (WIN_W + WIN_GAP)));
  return { x: (n % cols) * (WIN_W + WIN_GAP), y: (Math.floor(n / cols) % 6) * 32 };
}

const sameArc = (a: Arc, b: Arc) => a.score === b.score && a.from.join() === b.from.join() && a.to.join() === b.to.join();

export default function MapView({ posts, pulsing, legend, onSpread, onGraph }: {
  posts: Post[];
  /** Місця, про які щойно вийшов допис: їхні точки пульсують */
  pulsing?: ReadonlySet<string>;
  /** Легенда в правому верхньому куті карти */
  legend?: ReactNode;
  onSpread?: (postId: string) => void;
  onGraph?: (postId: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const modals = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const markerLayer = useRef<LayerGroup | null>(null);
  const arcLayer = useRef<LayerGroup | null>(null);
  const [L, setL] = useState<Leaflet | null>(null);
  const { meta, byId } = useData();
  const [placeId, setPlaceId] = useState<string | null>(null);
  /** Окремі вікна дописів, у порядку відкриття; slot — початкове місце вікна */
  const [detached, setDetached] = useState<{ post: Post; slot: XY }[]>([]);
  const opened = useRef(0);
  const [arcs, setArcs] = useState<Record<string, Arc>>({});
  const [focus, setFocus] = useState<Windows['focus']>(null);
  const lastArc = useRef<string | null>(null);

  const placeOf = useCallback((id: string) => meta.places.find(p => p.id === id), [meta.places]);

  // Карта створюється один раз: нові пости зі стріму оновлюють лише шари, не скидаючи вибір і камеру
  useEffect(() => {
    let cancelled = false;
    import('leaflet').then(mod => {
      if (cancelled || !el.current) return;
      const m = mod.map(el.current).setView(clientConfig.map.center, clientConfig.map.zoom);
      mod.tileLayer(clientConfig.map.tilesUrl, { maxZoom: 18, attribution: clientConfig.map.attribution }).addTo(m);
      map.current = m;
      markerLayer.current = mod.layerGroup().addTo(m);
      arcLayer.current = mod.layerGroup().addTo(m);
      setL(mod);
    });
    return () => { cancelled = true; map.current?.remove(); map.current = null; };
  }, []);

  const byPlace = useMemo(() => {
    const out = new Map<string, Post[]>();
    for (const p of posts) for (const id of p.locations) out.set(id, [...(out.get(id) ?? []), p]);
    for (const list of out.values()) list.sort(newestFirst);
    return out;
  }, [posts]);

  useEffect(() => {
    if (!L || !markerLayer.current) return;
    markerLayer.current.clearLayers();
    let selected: CircleMarker | null = null;
    for (const [id, list] of byPlace) {
      const place = placeOf(id);
      if (!place) continue;
      const radius = 6 + Math.sqrt(list.length) * 4;
      if (pulsing?.has(id)) L.circleMarker([place.lat, place.lon], { radius, className: 'map-pulse', interactive: false }).addTo(markerLayer.current);
      const c = L.circleMarker([place.lat, place.lon], { radius, ...(id === placeId ? MARKER_ON : MARKER) })
        .bindTooltip(`${place.name} — ${list.length}`, { direction: 'top' })
        .on('click', () => setPlaceId(id))
        .addTo(markerLayer.current);
      if (id === placeId) selected = c;
    }
    (selected as CircleMarker | null)?.bringToFront();
  }, [L, byPlace, placeId, placeOf, pulsing]);

  const setArc = useCallback((key: string, arc: Arc | null) => {
    setArcs(cur => {
      if (!arc) {
        if (!(key in cur)) return cur;
        const rest = { ...cur };
        delete rest[key];
        return rest;
      }
      if (cur[key] && sameArc(cur[key], arc)) return cur;
      lastArc.current = key;
      return { ...cur, [key]: arc };
    });
  }, []);

  const detach = useCallback((post: Post) => {
    setDetached(d => (d.some(x => x.post.id === post.id) ? d
      : [...d, { post, slot: slotOffset(++opened.current, modals.current?.clientWidth ?? WIN_W) }]));
    setFocus(f => ({ key: `post:${post.id}`, n: (f?.n ?? 0) + 1 }));
  }, []);

  // Червоні дуги всіх відкритих вікон; камера підлаштовується під щойно додану, якщо її не видно
  useEffect(() => {
    const layer = arcLayer.current, m = map.current;
    if (!L || !layer || !m) return;
    layer.clearLayers();
    let fly: ReturnType<typeof L.latLngBounds> | null = null;
    for (const [key, arc] of Object.entries(arcs)) {
      const from = arc.from.map(placeOf).filter(p => !!p);
      const to = arc.to.map(placeOf).filter(p => !!p);
      const bounds = L.latLngBounds([]);
      for (const a of from) for (const b of to) {
        const pts = rainbow([a.lat, a.lon], [b.lat, b.lon]);
        L.polyline(pts, { color: ARC_COLOR, weight: 1.5, opacity: 0.9, interactive: false }).addTo(layer);
        pts.forEach(p => bounds.extend(p));
      }
      for (const b of to) {
        L.circleMarker([b.lat, b.lon], { radius: 4, color: ARC_COLOR, fillColor: ARC_COLOR, fillOpacity: 1, weight: 1 })
          .bindTooltip(`${b.name} · ${Math.round(arc.score * 100)}%`, { permanent: true, direction: 'right', className: 'arc-tip' })
          .addTo(layer);
      }
      if (key === lastArc.current && bounds.isValid()) fly = bounds;
    }
    lastArc.current = null;
    if (fly && !m.getBounds().contains(fly)) {
      // ліворуч — смуга, зайнята вікнами (до правого краю найправішого, але не більше половини карти)
      const box = modals.current?.getBoundingClientRect();
      const right = box ? Math.max(0, ...Array.from(modals.current!.children).map(c => c.getBoundingClientRect().right - box.left)) : 0;
      const w = right + 24;
      m.flyToBounds(fly, { paddingTopLeft: [Math.min(w, m.getSize().x / 2), 24], paddingBottomRight: [24, 24], maxZoom: m.getZoom() });
    }
  }, [L, arcs, placeOf]);

  const closePlace = useCallback(() => setPlaceId(null), []);
  const closePost = useCallback((id: string) => setDetached(d => d.filter(x => x.post.id !== id)), []);

  // Esc закриває останнє відкрите вікно
  useEffect(() => {
    if (!placeId && detached.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (detached.length) closePost(detached[detached.length - 1].post.id);
      else closePlace();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [placeId, detached, closePlace, closePost]);

  const place = placeId ? placeOf(placeId) : undefined;
  const placePosts = useMemo(() => (placeId ? byPlace.get(placeId) ?? [] : []), [byPlace, placeId]);
  const ctx = useMemo<Windows>(() => ({ placeOf, detach, setArc, focus, spread: onSpread, graph: onGraph }), [placeOf, detach, setArc, focus, onSpread, onGraph]);

  return (
    <>
      <div className="map-wrap">
        <div ref={el} className="map" />
        {legend}
        {(place || detached.length > 0) && (
          <WindowsCtx.Provider value={ctx}>
            <div className="map-modals" ref={modals}>
              {place && (
                <PostsWindow key={`place:${place.id}`} winKey={`place:${place.id}`} title={`📍 ${place.name}`}
                  sub={`${placePosts.length} постів`} posts={placePosts} context={[place.id]} wordsPlace={place.id} onClose={closePlace} />
              )}
              {detached.map(({ post: p, slot }) => (
                <PostsWindow key={`post:${p.id}`} winKey={`post:${p.id}`} title="📰 Допис" sub={byId[p.providerId]?.name ?? p.providerId}
                  posts={[p]} context={p.locations} initial={p.id} start={slot} onClose={() => closePost(p.id)} />
              ))}
            </div>
          </WindowsCtx.Provider>
        )}
      </div>
      <p className="muted small">
        Точки — місця, згадані в постах (простий довідник місць). Розмір відповідає кількості згадок.
        Клік по точці відкриває її пости; клік по посту показує найближчий зв’язок: <span style={{ color: ARC_COLOR }}>червона дуга</span> — в іншому місці, вікно поруч — у цьому самому.
        «Відкрити окремо» лишає допис у власному вікні: таких вікон може бути скільки завгодно. Вікна перетягуються за шапку, подвійний клік по шапці — на місце.
      </p>
    </>
  );
}

/**
 * Вікно дописів — однакове для місця, найближчого зв’язку й окремого допису. Власний вибір поста:
 * для обраного — оригінал і найближчий зв’язок (дуга на карті або таке саме вікно поруч).
 */
function PostsWindow({ winKey, title, sub, posts, context, wordsPlace, initial = null, linked = false, note, base = ZERO, start = ZERO, onClose }: {
  winKey: string;
  title: string;
  sub?: string;
  posts: Post[];
  /** Місця вікна: від них дуга; зв’язок, що має спільне місце (або без місця), відкривається поруч */
  context: string[];
  /** Показувати слова лише для цього місця (вікно місця) */
  wordsPlace?: string;
  initial?: string | null;
  /** Вікно найближчого зв’язку іншого вікна */
  linked?: boolean;
  note?: ReactNode;
  /** Від чого відраховується місце вікна: для вікна зв’язку — місце батьківського, тож воно рухається разом із ним */
  base?: XY;
  /** Початкове зміщення від base; перетягування за шапку його змінює, подвійний клік — повертає */
  start?: XY;
  onClose: () => void;
}) {
  const { placeOf, setArc, focus } = useContext(WindowsCtx);
  const { meta } = useData();
  const root = useRef<HTMLElement>(null);
  const [sel, setSel] = useState<string | null>(initial);
  const [nearest, setNearest] = useState<Nearest | null>(null);
  const [sideOpen, setSideOpen] = useState(true);
  const [flash, setFlash] = useState(false);
  const [off, setOff] = useState<XY>(start);
  const [z, setZ] = useState(() => ++zTop);
  const drag = useRef<{ id: number; x: number; y: number; off: XY } | null>(null);
  const selected = posts.find(p => p.id === sel) ?? null;
  const pos = { x: base.x + off.x, y: base.y + off.y };
  const raise = () => { if (z !== zTop) setZ(++zTop); };

  const onDragStart = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, a')) return;
    // на вузькому екрані вікна стоять стосом, без перетягування
    if (root.current && getComputedStyle(root.current).position === 'static') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, off };
  };
  const onDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const box = root.current?.parentElement?.getBoundingClientRect();
    const w = root.current?.offsetWidth ?? WIN_W;
    let x = d.off.x + e.clientX - d.x, y = d.off.y + e.clientY - d.y;
    if (box) {
      // шапка лишається в межах карти: вікно можна відсунути вбік, але не загубити
      x = Math.min(Math.max(x, -base.x - w + KEEP_VISIBLE), box.width - base.x - KEEP_VISIBLE);
      y = Math.min(Math.max(y, -base.y), box.height - base.y - 40);
    }
    setOff({ x, y });
  };
  const onDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  useEffect(() => {
    if (focus?.key !== winKey) return;
    setZ(++zTop);
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(t);
  }, [focus, winKey]);

  // Найближчий зв’язок обраного поста (серед усіх джерел порталу)
  useEffect(() => {
    setSideOpen(true);
    if (!sel) { setNearest(null); return; }
    let alive = true;
    setNearest({ postId: sel, state: 'loading' });
    api.related(sel)
      .then(d => alive && setNearest({ postId: sel, state: 'done', rel: nearestOf(d.related) }))
      .catch(() => alive && setNearest({ postId: sel, state: 'error' }));
    return () => { alive = false; };
  }, [sel]);

  const near = nearest?.state === 'done' && nearest.postId === selected?.id ? nearest.rel : null;
  const here = context.filter(id => placeOf(id));
  const nearHere = near ? near.post.locations.filter(id => placeOf(id)) : [];
  const same = !!near && (here.length === 0 || nearHere.length === 0 || nearHere.some(id => here.includes(id)));
  const arcTo = near && !same ? nearHere : [];

  // Дуга — від найконкретнішого місця вікна (у довіднику міста йдуть перед країнами)
  const arcKey = `${here[0] ?? ''}>${arcTo.join(',')}|${near?.score ?? ''}`;
  useEffect(() => {
    setArc(winKey, near && arcTo.length && here[0] ? { from: [here[0]], to: arcTo, score: near.score } : null);
  }, [arcKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setArc(winKey, null), [winKey, setArc]);

  const facts = near ? `схожість ${Math.round(near.score * 100)}% · ${fmtDelay(near.delayMinutes)} · ${meta.reactions[near.reaction] ?? near.reaction}` : '';

  return (
    <>
      <section ref={root} className={`map-modal ${linked ? 'linked' : ''} ${flash ? 'flash' : ''}`} role="dialog" aria-label={title}
        style={{ ['--x' as string]: `${pos.x}px`, ['--y' as string]: `${pos.y}px`, zIndex: z }} onPointerDownCapture={raise}>
        <header className="map-modal-head drag" title="Перетягніть, щоб пересунути; подвійний клік — на місце"
          onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}
          onDoubleClick={e => { if (!(e.target as HTMLElement).closest('button, a')) setOff(start); }}>
          <strong>{title}</strong>
          {sub && <span className="muted small">{sub}</span>}
          <button className="btn icon" onClick={onClose} aria-label="Закрити">✕</button>
        </header>
        <ol className="mp-list">
          {note && <li className="mp-note small">{note}</li>}
          {posts.map(p => (
            <PostItem key={p.id} post={p} wordsPlace={wordsPlace} on={p.id === sel} detachable={linked}
              near={!!near && same && near.post.id === p.id}
              onSelect={() => setSel(id => (id === p.id ? null : p.id))}>
              {p.id === sel && nearest?.postId === p.id && (
                <NearestNote base={p} nearest={nearest} same={same} places={arcTo.map(id => placeOf(id)!.name)}
                  sideOpen={sideOpen} onShow={() => setSideOpen(true)} />
              )}
            </PostItem>
          ))}
        </ol>
      </section>
      {near && same && sideOpen && selected && (
        <PostsWindow key={`${winKey}>near:${near.post.id}`} winKey={`${winKey}>near`} linked
          base={pos} start={{ x: (root.current?.offsetWidth ?? WIN_W) + WIN_GAP, y: 0 }}
          title="↔ Найближчий зв’язок" sub={facts} posts={[near.post]} context={near.post.locations}
          note={<LinkWords base={near.post} other={selected} />} onClose={() => setSideOpen(false)} />
      )}
    </>
  );
}

function Words({ post, placeId }: { post: Post; placeId?: string }) {
  const { meta } = useData();
  const found = useMemo(() => locationMatches(`${post.title} ${post.summary}`), [post]);
  const ids = placeId ? [placeId] : post.locations;
  const name = (id: string) => meta.places.find(p => p.id === id)?.name ?? id;
  return (
    <div className="mp-words small">
      <span className="muted">Місце за словами:</span>{' '}
      {ids.length === 0 && <span className="muted">місце не визначено</span>}
      {ids.map(id => (
        <span key={id} className="mp-words">
          {!placeId && <span className="muted">📍 {name(id)}:</span>}
          {(found[id] ?? []).length ? found[id].map(w => <mark key={w} className="kw">{w}</mark>) : <span className="muted">—</span>}
        </span>
      ))}
    </div>
  );
}

function Meta({ post }: { post: Post }) {
  const { byId } = useData();
  const prov = byId[post.providerId];
  return (
    <div className="post-head small">
      <ProviderIcon provider={prov} size={18} />
      <span className="src">{prov?.name ?? post.providerId}</span>
      <time dateTime={post.publishedAt}>{fmtDateTime(post.publishedAt)}</time>
    </div>
  );
}

function PostItem({ post, wordsPlace, on, near, detachable, onSelect, children }: {
  post: Post; wordsPlace?: string; on: boolean; near: boolean; detachable: boolean; onSelect: () => void; children?: ReactNode;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (near) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [near]);
  return (
    <li ref={ref} className={`mp-item ${on ? 'on' : ''} ${near ? 'near' : ''}`} tabIndex={0} aria-current={on || undefined}
      onClick={e => { if (!(e.target as HTMLElement).closest('a, button, summary')) onSelect(); }}
      onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) onSelect(); }}>
      <Meta post={post} />
      <a className="mp-title" href={post.url} target="_blank" rel="noopener noreferrer">{post.title}</a>
      <Words post={post} placeId={wordsPlace} />
      {detachable && <ItemActions post={post} />}
      {on && <OriginInfo post={post} />}
      {on && !detachable && <SpreadLink post={post} />}
      {near && <div className="small near-mark">↔ найближчий зв’язок обраного поста</div>}
      {children}
    </li>
  );
}

function SpreadLink({ post }: { post: Post }) {
  const { spread } = useContext(WindowsCtx);
  if (!spread) return null;
  return (
    <div className="mp-actions small">
      <button className="link" onClick={() => spread(post.id)}>Карта поширення →</button>
    </div>
  );
}

/** «Відкрити окремо», «Поширення» і «Знайти зв’язки» для зв’язаного допису */
function ItemActions({ post }: { post: Post }) {
  const { detach, spread, graph } = useContext(WindowsCtx);
  return (
    <div className="mp-actions small">
      <button className="btn detach" onClick={() => detach(post)}>⧉ Відкрити окремо</button>
      {spread && <button className="link" onClick={() => spread(post.id)}>Поширення →</button>}
      {graph
        ? <button className="link" onClick={() => graph(post.id)}>Граф зв’язків →</button>
        : <a href={connectionsUrl(post.id)} target="_blank" rel="noopener noreferrer">Граф зв’язків ↗</a>}
    </div>
  );
}

function OriginInfo({ post }: { post: Post }) {
  const { byId } = useData();
  const [state, setState] = useState<{ id: string; trace?: OriginTrace; error?: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    setState(null);
    findOrigin(post.id).then(trace => alive && setState({ id: post.id, trace })).catch(() => alive && setState({ id: post.id, error: true }));
    return () => { alive = false; };
  }, [post.id]);

  if (!state || state.id !== post.id) return <div className="mp-origin muted small">Шукаю оригінал…</div>;
  if (state.error || !state.trace) return <div className="mp-origin err small">Не вдалося визначити оригінал.</div>;
  const t = state.trace;
  const pct = Math.round(ORIGINAL_MAX_SCORE * 100);
  if (t.kind === 'original') {
    return (
      <div className="mp-origin small">
        <span className="badge orig">✦ Оригінал</span>{' '}
        <span className="muted">{t.alone
          ? `схожих публікацій немає (схожість менше ${pct}%)`
          : `раніших публікацій цієї історії немає (схожість від ${Math.round(STORY_MIN_SCORE * 100)}%)${t.later ? ` · пізніших схожих: ${t.later}` : ''}`}</span>
      </div>
    );
  }
  const name = (p: Post) => byId[p.providerId]?.name ?? p.providerId;
  return (
    <div className="mp-origin small" onClick={e => e.stopPropagation()}>
      <a className="btn go-orig" href={t.origin.url} target="_blank" rel="noopener noreferrer">Перейти до оригіналу ↗</a>
      <span className="muted"> {name(t.origin)} · {fmtDateTime(t.origin.publishedAt)}</span>
      <details className="origin-path" open={t.path.length <= 3}>
        <summary>Шлях до оригіналу · {t.path.length} {t.path.length === 1 ? 'крок' : t.path.length < 5 ? 'кроки' : 'кроків'}</summary>
        <ol>
          <li className="muted">цей допис</li>
          {t.path.map((s, k) => (
            <li key={s.post.id} className={k === t.path.length - 1 ? 'orig' : ''}>
              <span className="muted">↑ схожість {Math.round(s.score * 100)}% · </span>
              <b>{name(s.post)}</b> <span className="muted">{fmtDateTime(s.post.publishedAt)}</span>{' '}
              {k === t.path.length - 1 && <span className="badge orig">✦ оригінал</span>}
              <div><a href={s.post.url} target="_blank" rel="noopener noreferrer">{s.post.title}</a></div>
              <ItemActions post={s.post} />
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

/** Слова, за якими знайдено зв’язок: спільні основи слів обох постів (і спільне місце, якщо є — воно додає до схожості). */
function LinkWords({ base, other }: { base: Post; other: Post }) {
  const { meta } = useData();
  const terms = useMemo(() => sharedTerms(base, other, 10), [base, other]);
  const places = base.locations.filter(id => other.locations.includes(id)).map(id => meta.places.find(p => p.id === id)?.name).filter(Boolean);
  return (
    <div className="mp-words small">
      <span className="muted">Зв’язок за словами:</span>{' '}
      {terms.map(t => (
        <mark key={t.stem} className="kw link" title={t.other.toLowerCase() === t.word.toLowerCase() ? undefined : `у зв’язаному пості: «${t.other}»`}>{t.word}</mark>
      ))}
      {places.map(n => <mark key={n} className="kw" title="Спільне місце додає до схожості">📍 {n}</mark>)}
      {terms.length === 0 && places.length === 0 && <span className="muted">—</span>}
    </div>
  );
}

function NearestNote({ base, nearest, same, places, sideOpen, onShow }: {
  base: Post; nearest: Nearest; same: boolean; places: string[]; sideOpen: boolean; onShow: () => void;
}) {
  const { meta } = useData();
  if (nearest.state === 'loading') return <div className="mp-near muted small">Шукаю найближчий зв’язок…</div>;
  if (nearest.state === 'error') return <div className="mp-near err small">Не вдалося знайти зв’язки.</div>;
  const rel = nearest.rel;
  if (!rel) return <div className="mp-near muted small">Споріднених постів поки немає.</div>;
  const facts = `схожість ${Math.round(rel.score * 100)}% · ${fmtDelay(rel.delayMinutes)} · ${meta.reactions[rel.reaction] ?? rel.reaction}`;
  return (
    <div className="mp-near small" onClick={e => e.stopPropagation()}>
      <div><b>Найближчий зв’язок</b> · {facts}</div>
      <LinkWords base={base} other={rel.post} />
      {same ? (
        !sideOpen && <button className="link" onClick={onShow}>Показати поруч →</button>
      ) : (
        <>
          <div><span className="arc-key" /> {places.join(', ')} — дуга на карті</div>
          <Meta post={rel.post} />
          <a href={rel.post.url} target="_blank" rel="noopener noreferrer">{rel.post.title}</a>
          <ItemActions post={rel.post} />
        </>
      )}
    </div>
  );
}
