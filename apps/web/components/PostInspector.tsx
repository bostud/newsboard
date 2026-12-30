'use client';
// Вікно перегляду допису: слова, на які спрацювали ловці, підсвічено кольором ловця; нижче — форми й основи,
// за якими стався збіг. Оригінал відкривається з підсвічуванням тих самих слів засобами браузера.
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { catcherHits, highlightUrl, type Catch, type Hit } from '@news/core/catchers';
import { fmtDateTime, useData } from '@/lib/data';
import { KIND_LABEL } from '@/lib/monitor';
import type { Post } from '@/lib/types';
import { ProviderIcon } from './ProviderIcon';

const colorVar = (color: string) => ({ '--node': color }) as CSSProperties;

/** Текст із підсвіченими збігами; де збіги різних ловців перекриваються, лишається перший */
function marked(s: string, hits: (Hit & { color: string; name: string })[]): ReactNode[] {
  const text = s.normalize('NFC'), out: ReactNode[] = [];
  let at = 0;
  for (const h of [...hits].sort((a, b) => a.at - b.at || b.end - a.end)) {
    if (h.at < at) continue;
    out.push(text.slice(at, h.at), <mark key={h.at} className="hit" style={colorVar(h.color)} title={`${h.name}: ${h.rule}`}>{text.slice(h.at, h.end)}</mark>);
    at = h.end;
  }
  out.push(text.slice(at));
  return out;
}

export function PostInspector({ post, catches, onClose, onOpen, onGraph }: {
  post: Post;
  /** Ловці, що спіймали допис */
  catches: Catch[];
  onClose: () => void;
  onOpen: (id: string) => void;
  onGraph: (id: string) => void;
}) {
  const { byId } = useData();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);

  const { title, summary, rows, url } = useMemo(() => {
    const found = catches.map(({ catcher, forms }) => ({ catcher, forms, hits: catcherHits(catcher, post) }));
    const paint = (part: 'title' | 'summary') => found.flatMap(({ catcher, hits }) => hits[part].map(h => ({ ...h, color: catcher.color, name: catcher.name })));
    const rows = found.map(({ catcher, hits }) => {
      const byRule = new Map<string, Map<string, number>>();
      [...hits.title, ...hits.summary].forEach((h, i) => {
        const forms = byRule.get(h.rule) ?? new Map<string, number>();
        byRule.set(h.rule, forms.set(hits.forms[i], (forms.get(hits.forms[i]) ?? 0) + 1));
      });
      return { catcher, total: hits.forms.length, rules: [...byRule].map(([rule, forms]) => ({ rule, forms: [...forms] })) };
    });
    return {
      title: marked(post.title, paint('title')), summary: marked(post.summary, paint('summary')), rows,
      // спершу форми з цього допису, далі — решта форм за період: у повному тексті вони теж можуть бути
      url: highlightUrl(post.url, [...found.flatMap(f => f.hits.forms), ...found.flatMap(f => f.forms)]),
    };
  }, [post, catches]);

  return (
    <dialog ref={dialog} className="inspector" aria-labelledby="inspector-title" onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div className="inspector-body">
        <div className="post-head">
          <ProviderIcon provider={byId[post.providerId]} size={22} />
          <span className="src">{byId[post.providerId]?.name ?? post.providerId}</span>
          <time dateTime={post.publishedAt}>{fmtDateTime(post.publishedAt)}</time>
          <span className="tag">{post.lang}</span>
          <button className="btn icon inspector-close" onClick={() => dialog.current?.close()} aria-label="Закрити">✕</button>
        </div>
        <h2 id="inspector-title">{title}</h2>
        {post.summary && <p className="inspector-text">{summary}</p>}

        <h3>На що спрацювало</h3>
        {rows.length === 0 && <p className="muted small">Жоден ловець уже не ловить цей допис.</p>}
        <ul className="inspector-rules">
          {rows.map(({ catcher, total, rules }) => (
            <li key={catcher.id} style={colorVar(catcher.color)}>
              <div><i className="swatch" /> <strong>{catcher.name}</strong> <span className="muted small">{KIND_LABEL[catcher.kind].toLowerCase()} · збігів у дописі: {total}</span></div>
              {rules.map(({ rule, forms }) => (
                <div key={rule} className="small">
                  <span className="muted">{catcher.kind === 'pattern' ? 'патерн' : 'основа'}</span> <code>{rule}</code> ←{' '}
                  {forms.map(([f, n]) => <span key={f} className="hit">{f}{n > 1 && ` ×${n}`}</span>)}
                </div>
              ))}
            </li>
          ))}
        </ul>

        <div className="row wrap">
          {url && <a className="btn primary" href={url} target="_blank" rel="noopener noreferrer">Оригінал із підсвічуванням ↗</a>}
          <button className="btn" onClick={() => { dialog.current?.close(); onOpen(post.id); }}>Як це поширюється</button>
          <button className="btn" onClick={() => { dialog.current?.close(); onGraph(post.id); }}>Граф зв’язків</button>
        </div>
        {url && <p className="muted small">На сторінці видання браузер виділить першу появу кожної знайденої форми (Chrome, Edge, Safari, Firefox 131+).</p>}
      </div>
    </dialog>
  );
}
