import { describe, expect, it } from 'vitest';
import { packBoxes, type Box } from '../src';

const boxes: Box[] = Array.from({ length: 150 }, (_, i) => ({ id: `n${i}`, w: 112, h: 60 + Math.round(80 / (i + 1)) }));
/** Порушення одним списком: expect на кожну з десятків тисяч пар робив тест повільним */
const check = (list: Box[], at: ReturnType<typeof packBoxes>, width: number) => {
  const bad: string[] = [];
  list.forEach((p, i) => {
    const a = at.get(p.id)!;
    if (Math.abs(a.x) + p.w / 2 > Math.max(width, p.w) / 2 + 0.01) bad.push(`${p.id} за межами`);
    for (const q of list.slice(0, i)) {
      const b = at.get(q.id)!;
      if (Math.abs(a.x - b.x) < (p.w + q.w) / 2 && Math.abs(a.y - b.y) < (p.h + q.h) / 2) bad.push(`${p.id} × ${q.id}`);
    }
  });
  expect(at.size).toBe(list.length);
  expect(bad).toEqual([]);
};

describe('packBoxes', () => {
  it('вузли не перетинаються і не виходять за ширину, зокрема на вузькому екрані', () => {
    for (const width of [800, 340, 80]) check(boxes, packBoxes(boxes, width), width);
  });
  it('новий або більший вузол не зсуває решту', () => {
    const before = packBoxes(boxes.slice(0, 40), 800);
    const after = packBoxes(boxes.slice(0, 41), 800, before);
    for (const [id, p] of before) expect(after.get(id)).toEqual(p);
    const grown = boxes.slice(0, 40).map((b, i) => (i === 5 ? { ...b, h: b.h + 10 } : b));
    check(grown, packBoxes(grown, 800, before), 800);
  });
});
