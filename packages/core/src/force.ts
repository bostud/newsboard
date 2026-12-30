import type { XY } from './bubbles';

// Силова розкладка графа: вершини відштовхуються, ребра стягують, а підписи не накладаються. Без випадковості:
// той самий граф щоразу лягає однаково, а наявні вершини (prev) лишаються близько до своїх місць.

export interface ForceNode {
  id: string;
  /** Радіус вершини і ширина підпису під нею, px */
  r: number;
  labelWidth: number;
  /** Замість кола з підписом — прямокутник із центром у вершині: опис ребра, що стоїть на ньому окремою вершиною */
  box?: { w: number; h: number };
}
export interface ForceEdge { a: string; b: string; /** Видима довжина ребра, якщо не звичайна */ length?: number }

/** EDGE — видима довжина ребра: має вмістити його підпис */
const LABEL_H = 18, GAP = 14, EDGE = 175, STEPS = 320;
/** Далі за цю відстань вершини не відштовхуються: незв’язані частини графа лишаються поруч */
const REACH = 380;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** Координати вершин навколо центра (0, 0); aspect — у скільки разів граф ширший, ніж вищий. */
export function forceLayout(nodes: ForceNode[], edges: ForceEdge[], { aspect = 1.8, prev = new Map<string, XY>() }: { aspect?: number; prev?: ReadonlyMap<string, XY> } = {}): Map<string, XY> {
  const n = nodes.length;
  const index = new Map(nodes.map((x, i) => [x.id, i]));
  const links = edges.flatMap(e => { const i = index.get(e.a), j = index.get(e.b); return i === undefined || j === undefined ? [] : [{ i, j, length: e.length ?? EDGE }]; });
  const degree = new Array<number>(n).fill(0);
  for (const l of links) { degree[l.i]++; degree[l.j]++; }
  const x = new Float64Array(n), y = new Float64Array(n);
  nodes.forEach((v, i) => {
    const old = prev.get(v.id);
    // нова вершина — біля вже розміщеного сусіда, решта — спіраллю від центра
    const near = old ? undefined : links.map(l => (l.i === i ? l.j : l.j === i ? l.i : -1)).map(j => (j < 0 ? undefined : prev.get(nodes[j].id))).find(Boolean);
    const d = 46 * Math.sqrt(i + 0.5);
    x[i] = old?.x ?? (near?.x ?? 0) + Math.cos(i * GOLDEN) * (near ? 70 : d * Math.sqrt(aspect));
    y[i] = old?.y ?? (near?.y ?? 0) + Math.sin(i * GOLDEN) * (near ? 70 : d / Math.sqrt(aspect));
  });
  const half = nodes.map(v => v.box ? { w: (v.box.w + GAP) / 2, top: (v.box.h + GAP) / 2, bottom: (v.box.h + GAP) / 2 } : ({ w: Math.max(v.r, v.labelWidth / 2) + GAP / 2, top: v.r + GAP / 2, bottom: v.r + LABEL_H + GAP / 2 }));

  /** Розсуває прямокутники «вершина з підписом» у тому напрямку, де зсув менший; false — накладань немає */
  const separate = () => {
    let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const ox = half[i].w + half[j].w - Math.abs(x[i] - x[j]);
      const below = y[i] <= y[j];
      const oy = below ? y[i] + half[i].bottom - (y[j] - half[j].top) : y[j] + half[j].bottom - (y[i] - half[i].top);
      if (ox <= 0.01 || oy <= 0.01) continue;
      moved = true;
      if (oy < ox) { const m = oy / 2 * (below ? -1 : 1); y[i] += m; y[j] -= m; }
      else { const m = ox / 2 * (x[i] <= x[j] ? -1 : 1); x[i] += m; x[j] -= m; }
    }
    return moved;
  };

  const kept = nodes.filter(v => prev.has(v.id)).length;
  // майже весь граф уже розкладено — лише підправляємо
  const start = kept > n / 2 ? 0.25 : 1;
  for (let step = 0; step < STEPS; step++) {
    const heat = start * (1 - step / STEPS);
    const dx = new Float64Array(n), dy = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const ex = x[i] - x[j], ey = y[i] - y[j], d2 = Math.max(ex * ex + ey * ey, 100);
      if (d2 > REACH * REACH) continue;
      const f = 2200 / d2;
      dx[i] += ex * f; dx[j] -= ex * f; dy[i] += ey * f; dy[j] -= ey * f;
    }
    for (const { i, j, length } of links) {
      const ex = x[j] - x[i], ey = y[j] - y[i], d = Math.hypot(ex, ey) || 1;
      const ideal = length + nodes[i].r + nodes[j].r;
      // вершина з багатьма зв’язками не має стягувати всіх у купу
      const f = (d - ideal) / d * 0.5 / Math.sqrt(Math.max(1, Math.min(degree[i], degree[j])));
      dx[i] += ex * f; dy[i] += ey * f; dx[j] -= ex * f; dy[j] -= ey * f;
    }
    for (let i = 0; i < n; i++) {
      dx[i] -= x[i] * 0.05 / aspect; dy[i] -= y[i] * 0.05 * aspect;
      const move = Math.hypot(dx[i], dy[i]) || 1, limit = 2 + 40 * heat;
      x[i] += dx[i] / move * Math.min(move, limit) * (0.3 + heat); y[i] += dy[i] / move * Math.min(move, limit) * (0.3 + heat);
    }
    if (step > STEPS / 3) separate();
  }
  // наостанок — лише накладання, що лишилися
  for (let k = 0; k < STEPS && separate(); k++);
  return new Map(nodes.map((v, i) => [v.id, { x: x[i], y: y[i] }]));
}
