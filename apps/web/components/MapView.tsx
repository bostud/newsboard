'use client';
import { useEffect, useRef } from 'react';
import type { Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useData } from '@/lib/data';
import { clientConfig } from '@/lib/config';
import type { Post } from '@/lib/types';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Шар «карта»: місця, згадані в постах; розмір кола — кількість згадок. */
export default function MapView({ posts }: { posts: Post[] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const { meta } = useData();

  useEffect(() => {
    let cancelled = false;
    import('leaflet').then(L => {
      if (cancelled || !el.current) return;
      map.current?.remove();
      const m = L.map(el.current).setView(clientConfig.map.center, clientConfig.map.zoom);
      map.current = m;
      L.tileLayer(clientConfig.map.tilesUrl, { maxZoom: 18, attribution: clientConfig.map.attribution }).addTo(m);
      const byPlace = new Map<string, Post[]>();
      for (const p of posts) for (const id of p.locations) byPlace.set(id, [...(byPlace.get(id) ?? []), p]);
      for (const [id, list] of byPlace) {
        const place = meta.places.find(x => x.id === id);
        if (!place) continue;
        L.circleMarker([place.lat, place.lon], { radius: 6 + Math.sqrt(list.length) * 4, color: '#1f3a5f', fillColor: '#4a8fe7', fillOpacity: 0.5 })
          .addTo(m)
          .bindPopup(`<b>${esc(place.name)}</b> — ${list.length}<br>${list.slice(0, 6).map(p => `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a>`).join('<br>')}`);
      }
    });
    return () => { cancelled = true; map.current?.remove(); map.current = null; };
  }, [posts, meta.places]);

  return (
    <>
      <div ref={el} className="map" />
      <p className="muted small">Точки — місця, згадані в постах (простий довідник місць). Розмір відповідає кількості згадок.</p>
    </>
  );
}
