'use client';
// Персональний моніторинг (P2T): таблиця ловців, граф «допис → тема», де вершина — ловець, і дописи вибраного ловця.
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { Catch } from '@news/core/catchers';
import { GENERAL_GROUP, type PostGroup } from '@news/core/groups';
import { fmtDateTime, fmtShare, useData } from '@/lib/data';
import { KIND_LABEL, type Monitor } from '@/lib/monitor';
import type { Post } from '@/lib/types';
import { CatcherForm } from './CatcherForm';
import { MentionsGraph } from './MentionsGraph';
import { PostInspector } from './PostInspector';

export function MonitorView({ monitor, posts, period, groups, pulsing, legend, resetKey, onOpen, onGraph }: {
  monitor: Monitor;
  /** Дописи періоду */
  posts: Post[];
  period: string;
  /** Групи дописів за ловцями; «Загальне» — неспіймані */
  groups: PostGroup[];
  pulsing: ReadonlySet<string>;
  legend: ReactNode;
  resetKey: number;
  onOpen: (id: string) => void;
  onGraph: (id: string) => void;
}) {
  const { meta } = useData();
  const { catchers, catches, state, save, remove } = monitor;
  const [picked, setPicked] = useState<string | null>(null);
  /** id ловця, якого змінюють; 'new' — форма нового */
  const [editing, setEditing] = useState<string | null>(null);
  const [inspected, setInspected] = useState<Post | null>(null);

  const styles = useMemo(() => new Map(catchers.map(c => [c.id, { color: c.color, background: c.background }])), [catchers]);
  // ловець без дописів теж вершина графа: видно, що він є і мовчить
  const nodes = useMemo(() => {
    const quiet = catches.filter(c => !c.posts.length).map(c => ({ id: c.catcher.id, name: c.catcher.name, posts: [] as Post[] }));
    return [...groups.filter(g => g.id !== GENERAL_GROUP), ...quiet, ...groups.filter(g => g.id === GENERAL_GROUP)];
  }, [groups, catches]);
  const caught = posts.length - (groups.find(g => g.id === GENERAL_GROUP)?.posts.length ?? 0);
  const full = catchers.length >= meta.limits.catchersMax;

  if (state === 'loading') return <p className="muted">Завантаження ловців…</p>;
  if (state === 'failed') return <p className="err">Не вдалося завантажити ловців. Перевірте з’єднання і відкрийте вкладку знову.</p>;

  const source = catchers.find(c => c.id === editing) ?? null;
  const form = editing && (
    <CatcherForm key={editing} source={source} index={catchers.length} posts={posts} period={period}
      onSave={async input => { await save(input, source?.id); setEditing(null); }}
      onDelete={async () => { await remove(editing); setEditing(null); if (picked === editing) setPicked(null); }}
      onCancel={() => setEditing(null)} />
  );

  return (
    <>
      <div className="row between wrap">
        <p className="muted small monitor-note">Ловці персональні: їх бачите лише ви, на цьому дашборді.</p>
        <button className="btn" onClick={() => setEditing('new')} disabled={full || editing === 'new'} title={full ? `Не більше ${meta.limits.catchersMax} ловців на дашборді` : undefined}>+ Додати ловця</button>
      </div>
      {form}
      {catchers.length === 0
        ? !form && <p>Ще немає жодного ловця. Додайте слово, фразу чи патерн — і тут буде видно, яка частка дописів про це, а нові дописи пульсуватимуть на графі.</p>
        : (
          <>
            <p className="muted small" id="monitor-total">{period}: дописів {posts.length}, спіймано хоча б одним ловцем {caught} ({fmtShare(posts.length ? caught / posts.length : 0)})</p>
            <div className="table-wrap">
              <table className="table monitor-table" aria-describedby="monitor-total">
                <thead>
                  <tr>
                    <th scope="col">Ловець</th><th scope="col">Умова</th><th scope="col" className="num">Дописів</th>
                    <th scope="col">% від загальних</th><th scope="col" className="num">Збігів</th><th scope="col">Останній</th><th scope="col" aria-label="Дії" />
                  </tr>
                </thead>
                <tbody>
                  {catches.map(c => <Row key={c.catcher.id} c={c} on={picked === c.catcher.id} pulsing={pulsing.has(c.catcher.id)}
                    onPick={() => setPicked(picked === c.catcher.id ? null : c.catcher.id)} onEdit={() => setEditing(c.catcher.id)} />)}
                </tbody>
              </table>
            </div>
            <MentionsGraph kind="topics" groups={nodes} pulsing={pulsing} legend={legend} resetKey={resetKey} styles={styles} selection={[picked, setPicked]}
              onOpen={onOpen} onGraph={onGraph} onInspect={setInspected} />
          </>
        )}
      {inspected && (
        <PostInspector key={inspected.id} post={inspected} catches={catches.filter(c => c.posts.some(p => p.id === inspected.id))}
          onClose={() => setInspected(null)} onOpen={onOpen} onGraph={onGraph} />
      )}
    </>
  );
}

function Row({ c: { catcher, posts, matches, mentions, share }, on, pulsing, onPick, onEdit }: {
  c: Catch; on: boolean; pulsing: boolean; onPick: () => void; onEdit: () => void;
}) {
  const last = posts[0];
  return (
    <tr className={on ? 'on' : ''} style={{ '--node': catcher.color } as CSSProperties}>
      <th scope="row"><span className="row"><i className={`swatch ${pulsing ? 'pulse' : ''}`} /> {catcher.name}</span></th>
      <td>
        <code>{catcher.query}</code>
        <div className="muted small">{KIND_LABEL[catcher.kind]}{catcher.kind === 'context' && `, згадувань > ${catcher.minCount}`}</div>
      </td>
      <td className="num">{posts.length}</td>
      <td><span className="share"><span className="pair-bar"><i style={{ width: `${share * 100}%` }} /></span> {fmtShare(share)}</span></td>
      <td className="num">{matches}{matches === 0 && mentions > 0 && <div className="muted small">згадувань {mentions}, треба &gt; {catcher.minCount}</div>}</td>
      <td>{last ? <time dateTime={last.publishedAt} title={last.title}>{fmtDateTime(last.publishedAt)}</time> : <span className="muted">—</span>}</td>
      <td>
        <span className="row">
          <button className="link" onClick={onPick} aria-pressed={on} disabled={!posts.length && !on}>{on ? 'Сховати дописи' : 'Переглянути дописи'}</button>
          <button className="link" onClick={onEdit} aria-label={`Змінити ловця «${catcher.name}»`}>Змінити</button>
        </span>
      </td>
    </tr>
  );
}
