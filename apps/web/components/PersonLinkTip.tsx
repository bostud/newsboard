'use client';
// Підказка ребра: кого пов’язано, чим саме і за який період. Те саме є в таблиці історії, тож підказка лише прискорює.
import { useState, type FocusEvent, type PointerEvent, type RefObject } from 'react';
import { edgeText, fmtLinkPeriod } from '@/lib/person-links';
import { count } from '@/lib/ratings';
import type { PersonLink } from '@/lib/types';

const WIDTH = 300;
interface Tip { link: PersonLink; x: number; y: number }

/** Стан підказки й обробники для ребра; box — контейнер, відносно якого її розміщено */
export function useLinkTip(box: RefObject<HTMLElement | null>) {
  const [tip, setTip] = useState<Tip | null>(null);
  const show = (link: PersonLink, clientX: number, clientY: number) => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.max(4, Math.min(clientX - r.left + 14, r.width - WIDTH - 4));
    setTip({ link, x: x + el.scrollLeft, y: clientY - r.top + 16 });
  };
  const hide = () => setTip(null);
  const handlers = (link: PersonLink) => ({
    onPointerMove: (e: PointerEvent) => { if (e.pointerType === 'mouse') show(link, e.clientX, e.clientY); },
    onPointerLeave: hide,
    onFocus: (e: FocusEvent<SVGElement>) => {
      if (!e.currentTarget.matches(':focus-visible')) return;
      const r = e.currentTarget.getBoundingClientRect();
      show(link, r.left + r.width / 2, r.top + r.height / 2);
    },
    onBlur: hide,
  });
  return { tip, hide, handlers };
}

export function PersonLinkTip({ tip, nameOf, terms }: { tip: Tip | null; nameOf: (id: string) => string; terms: string[][] }) {
  if (!tip) return null;
  const { link: l } = tip;
  const t = edgeText(l.topics, terms);
  const row = (label: string, list: string[]) => list.length > 0 && <div><span className="muted">{label}:</span> {list.join(', ')}</div>;
  return (
    <div className="link-tip small" role="status" style={{ left: tip.x, top: tip.y, width: WIDTH }}>
      <b>{nameOf(l.a)} ↔ {nameOf(l.b)}</b>
      <div>{count(l.posts, 'допис', 'дописи', 'дописів')} · {fmtLinkPeriod(l.first, l.last)}</div>
      {row('Теми', t.themes)}
      {row('Іменники', t.nouns)}
      {row('Організації, країни, місця', t.context)}
    </div>
  );
}
