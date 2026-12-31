'use client';
// «Зв’язки персон»: вершини — персони (у спорті й команди), згадані в одному дописі, на ребрах — теми та іменники, що їх
// об’єднують, і за який період. Без вибраної персони — усі зв’язки, з вибраною — граф від неї. Нижче — історія з оригіналами.
// Два вигляди: «Граф» (на ребрі головне, ключові слова відсіюють) і «Описи зв’язків» (на ребрі всі причини, слова підсвічують).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type PersonFilter } from '@/lib/api';
import { useData } from '@/lib/data';
import { usePref } from '@/lib/hooks';
import { dayInput, dayRange, linkKey, periodDays, useDebounced, useSelection, useTerms, type Selection } from '@/lib/person-links';
import { count } from '@/lib/ratings';
import type { PersonLink, Topic } from '@/lib/types';
import { PersonLinkDetails } from './PersonLinkDetails';
import { PersonLinksGraph } from './PersonLinksGraph';
import { PersonLinksHistory } from './PersonLinksHistory';
import { PersonReasonsGraph } from './PersonReasonsGraph';
import { PersonSearch } from './PersonSearch';
import { PersonStar } from './PersonStar';

type Ref = { id: string; name: string };
const VIEWS = [['graph', 'Граф'], ['reasons', 'Описи зв’язків']] as const;
type View = (typeof VIEWS)[number][0];
/** Скільки вершин показати спершу, скільки додавати і найбільше: описи займають значно більше місця */
const LIMITS: Record<View, { start: number; more: number; max: number }> = { graph: { start: 24, more: 20, max: 104 }, reasons: { start: 10, more: 8, max: 50 } };
const daysLabel = (d: number) => (d === 1 ? '24 години' : count(d, 'день', 'дні', 'днів'));

export default function PersonLinksView({ providers, person, onPerson }: { providers: string[]; person: Ref | null; onPerson: (p: Ref | null) => void }) {
  const { byId, meta } = useData();
  const retention = meta.limits.personLinksDays;
  const periods = periodDays(retention);
  const [days, setDays] = usePref<number>('personLinks.days', periods[periods.length - 1]);
  const period = periods.includes(days) ? days : periods[periods.length - 1];
  const [day, setDay] = useState('');
  const [provider, setProvider] = useState('');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const [view, setView] = usePref<View>('personLinks.view', 'graph', VIEWS.map(v => v[0]));
  const reasons = view === 'reasons';
  const [steps, setSteps] = useState(0);
  const { start, more, max } = LIMITS[view];
  const limit = Math.min(start + steps * more, max);
  /** Ребро, історію якого показано */
  const [picked, setPicked] = useState<{ a: Ref; b: Ref } | null>(null);
  /** Причина цього зв’язку, дописи якої показано */
  const [topic, setTopic] = useState<Topic | null>(null);
  /** Через яких персон дійшли до поточної */
  const [trail, setTrail] = useState<Ref[]>([]);

  const ids = provider && providers.includes(provider) ? provider : providers.join(',');
  const selection: Selection = useMemo(() => ({ providers: ids.split(','), days: period, day, q, person: person?.id }), [ids, period, day, q, person?.id]);
  const get = useCallback((f: PersonFilter) => (reasons ? api.personReasons(f, limit) : api.personGraph(f, limit)), [reasons, limit]);
  const { data: graph, stale, error } = useSelection(selection, get);
  const terms = useTerms(q);
  const searchIn = useCallback((): PersonFilter => ({
    providers: ids.split(','), ...(day ? dayRange(day) : period ? { since: new Date(Date.now() - period * 86_400_000).toISOString() } : {}),
  }), [ids, day, period]);

  useEffect(() => { setPicked(null); setTopic(null); setSteps(0); }, [person?.id, view]);
  const pickedKey = picked && `${picked.a.id}|${picked.b.id}`;
  const link = reasons && graph?.links.find(l => linkKey(l) === pickedKey);
  // ребро з усіма причинами показує всі свої дописи, а не лише з ключовим словом: звузити їх можна вибором причини
  const history: Selection = useMemo(() => (reasons && pickedKey ? { ...selection, q: '', topic: topic?.id } : selection), [selection, reasons, pickedKey, topic?.id]);
  const go = (p: Ref) => {
    if (p.id === person?.id) return;
    const back = trail.findIndex(t => t.id === p.id);
    setTrail(back >= 0 ? trail.slice(0, back) : person ? [...trail, person] : []);
    onPerson(p);
  };
  const showAll = () => { setTrail([]); onPerson(null); };
  const pickLink = (l: PersonLink | null) => {
    const ref = (id: string): Ref => ({ id, name: graph?.persons.find(p => p.id === id)?.name ?? id });
    setTopic(null);
    setPicked(l && linkKey(l) !== pickedKey ? { a: ref(l.a), b: ref(l.b) } : null);
  };

  const today = dayInput(Date.now());
  const filtered = !!(q || day || provider);
  const reset = () => { setText(''); setDay(''); setProvider(''); };
  // граф уже від цієї персони (поки вантажиться новий, на екрані попередній)
  const center = person && graph?.persons[0]?.id === person.id ? person : null;
  const marked = graph?.links.filter(l => l.marked).length ?? 0;
  const hidden = graph ? graph.total.persons - graph.persons.length : 0;

  return (
    <>
      <div className="row wrap stream-filters links-filters">
        <label>Період:{' '}
          <select value={day ? 'day' : period} onChange={e => { setDay(''); setDays(Number(e.target.value)); }}>
            {day && <option value="day">за датою</option>}
            {periods.map(d => <option key={d} value={d}>{d ? daysLabel(d) : 'увесь час'}</option>)}
          </select>
        </label>
        <label>або дата:{' '}
          <input type="date" value={day} max={today} min={retention ? dayInput(Date.now() - retention * 86_400_000) : undefined} onChange={e => setDay(e.target.value)} />
        </label>
        <label>Джерело:{' '}
          <select value={provider} onChange={e => setProvider(e.target.value)}>
            <option value="">усі</option>
            {providers.map(id => <option key={id} value={id}>{byId[id]?.name ?? id}</option>)}
          </select>
        </label>
        <PersonSearch filter={searchIn} onPick={go} />
        <input type="search" className="search" value={text} onChange={e => setText(e.target.value)} maxLength={200}
          placeholder={reasons ? 'Підсвітити на ребрах: переговори, санкції…' : 'Що об’єднує: переговори, санкції, футбол…'} aria-label="Ключові слова, що об’єднують персон" />
        {filtered && <button className="link small" onClick={reset}>Скинути фільтри</button>}
      </div>

      {graph && graph.topics.length > 0 && (
        <div className="topic-chips" role="group" aria-label="Найчастіші теми вибірки">
          {graph.topics.slice(0, 16).map(t => {
            const on = q.toLowerCase() === t.name.toLowerCase();
            return <button key={t.id} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setText(on ? '' : t.name)}>{t.name} <span className="chip-count">{t.posts}</span></button>;
          })}
        </div>
      )}

      <div className="row wrap links-head">
        <div className="seg" role="tablist" aria-label="Вигляд зв’язків">
          {VIEWS.map(([id, label]) => <button key={id} role="tab" aria-selected={view === id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>{label}</button>)}
        </div>
        {person ? (
          <nav className="crumbs" aria-label="Шлях графом">
            <button className="link" onClick={showAll}>Усі зв’язки</button>
            {trail.map(t => <span key={t.id}> › <button className="link" onClick={() => go(t)}>{t.name}</button></span>)}
            <span> › <b>{graph?.persons.find(p => p.id === person.id)?.name ?? person.name}</b></span>
          </nav>
        ) : <b>Усі зв’язки персон</b>}
        {graph && (
          <span className="muted small" aria-live="polite">
            {count(graph.total.posts, 'допис', 'дописи', 'дописів')} · {count(graph.total.persons, 'персона', 'персони', 'персон')} · {count(graph.total.links, 'зв’язок', 'зв’язки', 'зв’язків')}
            {graph.truncated && ' · враховано лише найновіші дописи, звузьте період'}
            {stale && ' · оновлення…'}
          </span>
        )}
        {reasons && q && !stale && graph?.marked !== undefined && graph.links.length > 0 && (
          <span className="small" role="status">
            {graph.marked === 0 ? <>«{q}» немає в описі жодного ребра. У тексті дописів шукає вигляд «Граф».</>
              : <>«{q}» є в описі {count(graph.marked, 'зв’язку', 'зв’язків', 'зв’язків')}{marked < graph.marked && `, на графі — ${marked}`}</>}
          </span>
        )}
        {error && <span className="err small" role="alert">Не вдалося завантажити зв’язки: {error}</span>}
      </div>

      {!graph && !error && <p className="muted">Завантаження…</p>}
      {graph && (
        <div className={stale ? 'stale' : undefined}>
          {graph.links.length === 0 ? (
            <p className="muted links-empty">
              {person ? `${person.name}: немає спільних згадок з іншими персонами` : 'Немає дописів, де разом згадано двох персон'}
              {day || provider || (q && !reasons) ? ' за цими фільтрами.' : ' за цей період.'} Зв’язки з’являються, щойно воркер збере відповідні дописи.
            </p>
          ) : reasons
            ? <PersonReasonsGraph graph={graph} center={center?.id ?? null} terms={terms} picked={pickedKey} onPick={pickLink} onPerson={go} />
            : center
            ? <PersonStar graph={graph} center={center.id} terms={terms} picked={pickedKey} onPick={pickLink} onPerson={go} />
            : <PersonLinksGraph graph={graph} terms={terms} picked={pickedKey} onPick={pickLink} onPerson={go} />}
          {hidden > 0 && (
            <p className="small links-more">
              <span className="muted">Показано {graph.persons.length} з {graph.total.persons} персон, найсильніші зв’язки першими.</span>{' '}
              {limit < max && <button className="link" onClick={() => setSteps(n => n + 1)}>Показати більше</button>}
            </p>
          )}
          <p className="muted small">
            Вершина — персона або команда, ребро — дописи, де їх згадано разом: чим товще, тим більше дописів.{' '}
            {reasons ? 'Між двома персонами одне ребро, на ньому — усі причини зв’язку: події й сфери, іменники, організації, країни; число — у скількох дописах.' : 'На ребрі — теми та іменники, що їх об’єднують.'}{' '}
            Клік по вершині будує граф від неї, клік по ребру {reasons ? 'відкриває його детальніше' : 'показує його дописи'}{center && !reasons ? ', наведення на персону підсвічує згаданих разом із нею' : ', вершини можна перетягувати'}. Теми визначають прості правила, тож можливі пропуски.
          </p>
        </div>
      )}
      {link && picked && (
        <PersonLinkDetails link={link} a={picked.a} b={picked.b} terms={terms} topic={topic?.id ?? null} onTopic={setTopic} onPerson={go} onClose={() => pickLink(null)} />
      )}
      <PersonLinksHistory selection={history} person={person} pair={picked} topic={picked && topic ? topic.name : null} terms={terms} retention={retention} onPerson={go} onClearPair={() => pickLink(null)} />
    </>
  );
}
