'use client';
// Одне ребро детальніше: усі причини зв’язку двох персон за групами, зі скількох дописів кожна. Вибрана причина
// лишає в історії нижче тільки свої дописи.
import { useEffect, useRef } from 'react';
import { topicMatches } from '@news/core/link-search';
import { fmtLinkPeriod } from '@/lib/person-links';
import { count } from '@/lib/ratings';
import type { PersonLink, Topic } from '@/lib/types';

type Ref = { id: string; name: string };
const GROUPS: [string, Topic['kind'][]][] = [
  ['Події та сфери', ['event', 'activity']], ['Іменники', ['noun']], ['Організації й компанії', ['org']], ['Країни й місця', ['country', 'place']],
];

export function PersonLinkDetails({ link, a, b, terms, topic, onTopic, onPerson, onClose }: {
  link: PersonLink;
  a: Ref;
  b: Ref;
  terms: string[][];
  topic: string | null;
  onTopic: (t: Topic | null) => void;
  onPerson: (p: Ref) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [a.id, b.id]);
  return (
    <section className="link-details" ref={box} aria-label={`Зв’язок: ${a.name} і ${b.name}`}>
      <div className="row wrap">
        <h2 className="group"><button className="link" onClick={() => onPerson(a)}>{a.name}</button> ↔ <button className="link" onClick={() => onPerson(b)}>{b.name}</button></h2>
        <span className="muted small">
          {count(link.posts, 'допис', 'дописи', 'дописів')} · {fmtLinkPeriod(link.first, link.last)} · {count(link.topics.length, 'причина', 'причини', 'причин')}
        </span>
        <button className="link small" onClick={onClose}>Закрити</button>
      </div>
      {link.topics.length === 0 && <p className="muted small">Тем не розпізнано: персон лише згадано в одному дописі.</p>}
      {GROUPS.map(([label, kinds]) => {
        const list = link.topics.filter(t => kinds.includes(t.kind));
        return list.length > 0 && (
          <div key={label} className="link-reasons" role="group" aria-label={label}>
            <span className="muted small">{label}</span>
            <div className="topic-chips">
              {list.map(t => (
                <button key={t.id} className={`chip ${topic === t.id ? 'on' : ''} ${terms.length && topicMatches(t, terms) ? 'found' : ''}`} aria-pressed={topic === t.id} onClick={() => onTopic(topic === t.id ? null : t)}>
                  {t.name} <span className="chip-count">{t.posts}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {link.topics.length > 0 && <p className="muted small">Клік по причині лишає в історії нижче тільки її дописи.</p>}
    </section>
  );
}
