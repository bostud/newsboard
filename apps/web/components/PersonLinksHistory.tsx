'use client';
// Історія зв’язків: персона А, персона Б, що їх об’єднує, і оригінал допису. Накопичується в базі й живе довше за самі дописи.
import { useCallback, useEffect, useState } from 'react';
import { api, type PersonFilter } from '@/lib/api';
import { fmtDateTime, useData } from '@/lib/data';
import { edgeText, useSelection, type Selection } from '@/lib/person-links';
import { count } from '@/lib/ratings';
import type { LinkedPerson, LinkedPost, PersonPair } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';

type Ref = { id: string; name: string };
const PAGE = 30, MAX = 480;
/** Скільки пар допису видно, доки не розгорнуто */
const PREVIEW = 3;

export function PersonLinksHistory({ selection, person, pair, topic, terms, retention, onPerson, onClearPair }: {
  selection: Selection;
  person: Ref | null;
  /** Вибране ребро: лише дописи, де згадано обох */
  pair: { a: Ref; b: Ref } | null;
  /** Вибрана причина зв’язку: лише її дописи */
  topic: string | null;
  terms: string[][];
  /** Скільки днів зберігається історія; 0 — без обмеження */
  retention: number;
  onPerson: (p: Ref) => void;
  onClearPair: () => void;
}) {
  const [limit, setLimit] = useState(PAGE);
  const a = pair?.a.id ?? person?.id, b = pair?.b.id;
  useEffect(() => setLimit(PAGE), [a, b, selection]);
  const get = useCallback((f: PersonFilter) => api.personLinks({ ...f, person: a }, limit, b), [a, b, limit]);
  const { data, stale, error } = useSelection(selection, get);
  const has = (p: PersonPair, id: string) => p.a.id === id || p.b.id === id;
  const pairsOf = (p: LinkedPost) => p.pairs
    .filter(x => (!a || has(x, a)) && (!b || has(x, b)))
    // персона, від якої йдемо, — завжди «А»
    .map(x => (person && x.b.id === person.id ? { a: x.b, b: x.a } : x));

  return (
    <section className={`links-history ${stale ? 'stale' : ''}`} aria-label="Історія зв’язків">
      <h2 className="group">
        Історія зв’язків{pair ? `: ${pair.a.name} ↔ ${pair.b.name}` : person ? `: ${person.name}` : ''}{topic && ` · ${topic}`}{' '}
        <span className="muted small">{retention ? `зберігається ${count(retention, 'день', 'дні', 'днів')}` : 'зберігається без обмеження'}</span>
        {pair && <> <button className="link small" onClick={onClearPair}>Показати всі пари</button></>}
      </h2>
      {error && <p className="err small" role="alert">Не вдалося завантажити історію: {error}</p>}
      {data && data.posts.length === 0 && <p className="muted">Записів немає.</p>}
      {data && data.posts.length > 0 && (
        <div className="table-wrap">
          <table className="table links-table">
            <thead><tr><th scope="col">Час</th><th scope="col">Персона А</th><th scope="col">Персона Б</th><th scope="col">Що об’єднує</th><th scope="col">Оригінал допису</th></tr></thead>
            {data.posts.map(p => <PostRows key={p.id} post={p} pairs={pairsOf(p)} terms={terms} onPerson={onPerson} />)}
          </table>
        </div>
      )}
      {data?.truncated && limit < MAX && <p><button className="btn" onClick={() => setLimit(l => Math.min(l + 2 * PAGE, MAX))}>Показати ще</button></p>}
      {data?.truncated && limit >= MAX && <p className="muted small">Показано найновіші {data.posts.length} дописів. Щоб побачити старіші, звузьте період або виберіть дату.</p>}
    </section>
  );
}

function PostRows({ post, pairs, terms, onPerson }: { post: LinkedPost; pairs: PersonPair[]; terms: string[][]; onPerson: (p: Ref) => void }) {
  const { byId } = useData();
  const [open, setOpen] = useState(false);
  const shown = open ? pairs : pairs.slice(0, PREVIEW);
  const hidden = pairs.length - shown.length;
  const span = shown.length + (pairs.length > PREVIEW ? 1 : 0);
  const t = edgeText(post.topics, terms);
  const who = (p: LinkedPerson) => <button className="link" onClick={() => onPerson(p)}>{p.name}</button>;
  return (
    <tbody>
      {shown.map((x, i) => (
        <tr key={`${x.a.id}|${x.b.id}`}>
          {i === 0 && <td rowSpan={span} className="nowrap"><time dateTime={post.publishedAt}>{fmtDateTime(post.publishedAt)}</time></td>}
          <td>{who(x.a)}</td>
          <td>{who(x.b)}</td>
          {i === 0 && (
            <>
              <td rowSpan={span}>
                <b>{t.title}</b>
                {t.rest && <div className="muted small">{[...new Set([...t.nouns, ...t.context])].filter(n => !t.title.split(' · ').includes(n)).join(', ')}</div>}
              </td>
              <td rowSpan={span} className="links-origin">
                <span className="row small"><ProviderIcon provider={byId[post.providerId]} size={16} /> {byId[post.providerId]?.name ?? post.providerId}</span>
                {post.url ? <a href={post.url} target="_blank" rel="noopener noreferrer">{post.title} ↗</a> : post.title}
                {post.summary && <details className="small"><summary className="muted">Текст допису</summary>{post.summary}</details>}
              </td>
            </>
          )}
        </tr>
      ))}
      {pairs.length > PREVIEW && (
        <tr><td colSpan={2}><button className="link small" onClick={() => setOpen(!open)}>{open ? 'Згорнути' : `Ще ${count(hidden, 'пара', 'пари', 'пар')}`}</button></td></tr>
      )}
    </tbody>
  );
}
