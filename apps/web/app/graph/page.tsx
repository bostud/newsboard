'use client';
// Граф зв’язків поза дашбордом. Стан — у хеші адреси: /graph#post=<id>&providers=a,b&mode=providers
// (старий формат /graph#<id> теж працює).
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { useData } from '@/lib/data';
import type { GraphMode, GraphState } from '@/components/GraphView';

const GraphView = dynamic(() => import('@/components/GraphView'), { ssr: false, loading: () => <p className="muted">Завантаження графа…</p> });

interface HashState { postId: string | null; providers: string[]; mode: GraphMode | null }

function readHash(): HashState {
  const raw = window.location.hash.replace(/^#/, '');
  if (raw && !raw.includes('=')) return { postId: decodeURIComponent(raw).trim() || null, providers: [], mode: null };
  const qs = new URLSearchParams(raw);
  const mode = qs.get('mode');
  return {
    postId: qs.get('post')?.trim() || null,
    providers: (qs.get('providers') ?? '').split(',').filter(Boolean),
    mode: mode === 'post' || mode === 'providers' ? mode : null,
  };
}

export default function GraphPage() {
  const { providers, ready } = useData();
  const [state, setState] = useState<HashState | null>(null);

  useEffect(() => {
    const read = () => setState(readHash());
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const onPick = useCallback((id: string) => setState(s => (s ? { ...s, postId: id } : s)), []);
  // адреса відбиває поточний вигляд, щоб нею можна було поділитися
  const onState = useCallback((s: GraphState) => {
    const qs = new URLSearchParams();
    if (s.postId) qs.set('post', s.postId);
    qs.set('mode', s.mode);
    if (s.providers.length && s.providers.length < providers.length) qs.set('providers', s.providers.join(','));
    history.replaceState(null, '', `#${qs}`);
  }, [providers.length]);

  if (!state || !ready) return null;
  const all = providers.map(p => p.id);
  return (
    <section className="dash">
      <div className="row between wrap">
        <h1>Граф зв’язків</h1>
        <Link className="btn" href="/">До порталу</Link>
      </div>
      <GraphView providers={all} initialProviders={state.providers} postId={state.postId} onPick={onPick}
        initialMode={state.mode ?? undefined} onState={onState} />
    </section>
  );
}
