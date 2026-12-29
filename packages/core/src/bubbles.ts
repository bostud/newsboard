// Розкладка вузлів без ребер: кожен вузол — прямокутник (коло з підписом), прямокутники не перетинаються.

export interface Box { id: string; w: number; h: number }
export interface XY { x: number; y: number }

/**
 * Розкладає вузли в порядку переліку від центра (0, 0) назовні в смузі шириною width; висота не обмежена.
 * Вузол лишається на попередньому місці (prev), якщо воно вільне, тож новий допис не перемішує граф.
 */
export function packBoxes(boxes: Box[], width: number, prev: ReadonlyMap<string, XY> = new Map(), gap = 6): Map<string, XY> {
  const out = new Map<string, XY>();
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const free = (x: number, y: number, b: Box) =>
    placed.every(p => Math.abs(p.x - x) >= (p.w + b.w) / 2 + gap || Math.abs(p.y - y) >= (p.h + b.h) / 2 + gap);
  const put = (b: Box, at: XY) => { out.set(b.id, at); placed.push({ ...at, w: b.w, h: b.h }); };
  const maxX = (b: Box) => Math.max(0, (width - b.w) / 2);

  const rest: Box[] = [];
  for (const b of boxes) {
    const p = prev.get(b.id);
    if (p && Math.abs(p.x) <= maxX(b) && free(p.x, p.y, b)) put(b, p);
    else rest.push(b);
  }
  for (const b of rest) {
    // кандидати — впритул до кожного вже розміщеного вузла; під найнижчим місце є завжди
    const mx = maxX(b);
    let best: XY | null = null, bestD = Infinity;
    const attempt = (x: number, y: number) => {
      const cx = Math.max(-mx, Math.min(mx, x));
      // ширина важить менше за висоту: граф розтягується вшир
      const d = (cx * 0.6) ** 2 + y ** 2;
      if (d < bestD && free(cx, y, b)) { best = { x: cx, y }; bestD = d; }
    };
    attempt(0, 0);
    for (const p of placed) {
      const dx = (p.w + b.w) / 2 + gap, dy = (p.h + b.h) / 2 + gap;
      for (const y of [p.y, p.y - (p.h - b.h) / 2, p.y + (p.h - b.h) / 2, 0]) { attempt(p.x - dx, y); attempt(p.x + dx, y); }
      for (const x of [p.x, p.x - dx / 2, p.x + dx / 2, 0]) { attempt(x, p.y - dy); attempt(x, p.y + dy); }
    }
    put(b, best!);
  }
  return out;
}
