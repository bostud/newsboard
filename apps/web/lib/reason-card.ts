'use client';
// Опис ребра на графі: усі причини зв’язку двох персон, вкладені в рядки. Розмір потрібен розкладці ще до малювання,
// тож текст міряємо самі.
import { linkLabel, topicMatches } from '@news/core/link-search';
import { fmtLinkPeriod } from './person-links';
import type { LinkedPerson, PersonLink, TopicCount } from './types';

export type ReasonStyle = 'theme' | 'noun' | 'context';
export interface ReasonWord { text: string; x: number; w: number; style: ReasonStyle; hit: boolean }
export interface ReasonCard { w: number; h: number; /** Кого пов’язано: ребро під сусідніми описами не завжди видно */ pair: string; head: string; lines: ReasonWord[][]; /** Скільки причин не вмістилося */ hidden: number }

export const CARD = { pad: 9, line: 15, max: 196 };
const PAIR = '600 11px', HEAD = '400 10.5px', FONT: Record<ReasonStyle, string> = { theme: '600 11.5px', noun: '400 11.5px', context: '400 11px' };
/** Найбільше рядків на групу: події й сфери, іменники, організації з країнами */
const ROWS: [ReasonStyle, keyof ReturnType<typeof linkLabel>, number][] = [['theme', 'themes', 3], ['noun', 'nouns', 2], ['context', 'context', 2]];

let ctx: CanvasRenderingContext2D | null = null, family = '';
function measure(s: string, font: string): number {
  if (!ctx) { ctx = document.createElement('canvas').getContext('2d')!; family = getComputedStyle(document.body).fontFamily; }
  ctx.font = `${font} ${family}`;
  return ctx.measureText(s).width;
}
function cut(s: string, font: string, max: number): string {
  if (measure(s, font) <= max) return s;
  let chars = [...s];
  while (chars.length > 1 && measure(`${chars.join('')}…`, font) > max) chars = chars.slice(0, -1);
  return `${chars.join('').trimEnd()}…`;
}

/** Прізвище; у китайських і корейських імен воно перше, тож такі — повністю */
const short = (p: LinkedPerson) => (p.kind === 'team' || /^(?:Кім|Сі|Лі|Ван) /u.test(p.name) ? p.name : p.name.slice(p.name.lastIndexOf(' ') + 1));

/** Причини, що відповідають ключовим словам, — перші у своїй групі, тож лишаються видимими. */
export function reasonCard(link: PersonLink, a: LinkedPerson, b: LinkedPerson, terms: string[][]): ReasonCard {
  const posts = new Map(link.topics.map((t: TopicCount) => [t.name, t.posts]));
  const label = linkLabel(link.topics, terms);
  const head = `${link.posts} доп. · ${fmtLinkPeriod(link.first, link.last)}`;
  const pair = cut(`${short(a)} ↔ ${short(b)}`, PAIR, CARD.max);
  const lines: ReasonWord[][] = [];
  let hidden = 0;
  for (const [style, group, rows] of ROWS) {
    const names = label[group], font = FONT[style], first = lines.length;
    for (let i = 0; i < names.length; i++) {
      const n = posts.get(names[i])!;
      const text = cut(n > 1 ? `${names[i]} ${n}` : names[i], font, CARD.max), w = measure(text, font);
      const row = lines[lines.length - 1], last = lines.length > first ? row[row.length - 1] : null;
      const x = last ? last.x + last.w + 9 : 0;
      const word = { text, w, style, hit: terms.length > 0 && topicMatches({ name: names[i] }, terms) };
      if (last && x + w <= CARD.max) row.push({ ...word, x });
      else if (lines.length - first < rows) lines.push([{ ...word, x: 0 }]);
      else { hidden += names.length - i; break; }
    }
  }
  if (!lines.length) { const text = 'Спільна згадка'; lines.push([{ text, x: 0, w: measure(text, FONT.noun), style: 'noun', hit: false }]); }
  const inner = Math.max(measure(pair, PAIR), measure(head, HEAD), ...lines.map(l => l[l.length - 1].x + l[l.length - 1].w), hidden ? 90 : 0);
  return { w: Math.ceil(inner) + 2 * CARD.pad, h: (lines.length + 2 + (hidden ? 1 : 0)) * CARD.line + 2 * CARD.pad - 4, pair, head, lines, hidden };
}
