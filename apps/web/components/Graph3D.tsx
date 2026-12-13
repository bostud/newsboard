'use client';
// Тривимірний граф (3d-force-graph / three.js). Бібліотека вантажиться лише при відкритті вигляду.
import { useEffect, useRef, useState } from 'react';
import type { ForceGraph3DInstance, LinkObject, NodeObject } from '3d-force-graph';
import { REACTION_COLORS, SAME_PROVIDER_COLOR, type GLink, type GModel, type GNode } from '@/lib/graph';

type N = NodeObject & GNode;
type L = LinkObject<N> & GLink;

const idOf = (end: unknown) => (typeof end === 'object' && end ? (end as N).id : end) as string;
/** Підпис-спрайт над вузлом (назва джерела): текст малюється на canvas і завжди повернутий до камери. */
function textSprite(THREE: typeof import('three'), text: string, nodeRadius: number) {
  const font = 40;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = `600 ${font}px system-ui, sans-serif`;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 24;
  canvas.height = font + 20;
  ctx.font = `600 ${font}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(11,15,20,.65)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#e7eaee';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 12, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false, transparent: true }));
  const h = 6;
  sprite.scale.set((canvas.width / canvas.height) * h, h, 1);
  sprite.position.y = nodeRadius + h;
  return sprite;
}

const FIT_DELAY_MS = 1500;

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export interface Graph3DProps {
  model: GModel;
  /** Колір вузла; перечитується, коли змінюється colorKey */
  colorOf: (n: GNode) => string;
  colorKey: string | number;
  /** Підпис при наведенні (простий текст) */
  tipOf: (n: GNode) => string;
  /** Постійний підпис над вузлом або null */
  labelOf: (n: GNode) => string | null;
  selectedId: string | null;
  onSelect: (n: GNode | null) => void;
  /** Зміна ключа (інший режим чи інший пост) — камера заново охоплює весь граф */
  fitKey: string;
}

export default function Graph3D({ model, colorOf, colorKey, tipOf, labelOf, selectedId, onSelect, fitKey }: Graph3DProps) {
  const el = useRef<HTMLDivElement>(null);
  const graph = useRef<ForceGraph3DInstance<N, L> | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const fitted = useRef(false);
  const labels = useRef<((n: N) => never) | undefined>(undefined);
  const refitOnStop = useRef(false);
  const fitTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // актуальні колбеки для акcесорів, створених один раз
  const cb = useRef({ colorOf, tipOf, labelOf, onSelect, selectedId });
  cb.current = { colorOf, tipOf, labelOf, onSelect, selectedId };

  const touchesSelected = (l: L) => !!cb.current.selectedId && (idOf(l.source) === cb.current.selectedId || idOf(l.target) === cb.current.selectedId);

  useEffect(() => {
    let cancelled = false;
    let ro: ResizeObserver | undefined;
    Promise.all([import('3d-force-graph'), import('three')])
      .then(([{ default: ForceGraph3D }, THREE]) => {
        if (cancelled || !el.current) return;
        const g = new ForceGraph3D(el.current, { controlType: 'orbit' }) as unknown as ForceGraph3DInstance<N, L>;
        g.backgroundColor('#0b0f14')
          .showNavInfo(false)
          .nodeRelSize(4)
          .nodeOpacity(0.95)
          .nodeResolution(16)
          // постійні підписи (назви джерел, центральний пост); решта — підказкою при наведенні
          .nodeThreeObjectExtend(true)
          .cooldownTime(6000)
          .nodeVal(n => n.val * (n.id === cb.current.selectedId ? 2.5 : 1))
          .nodeColor(n => cb.current.colorOf(n))
          .nodeLabel(n => `<div class="g-tip">${esc(cb.current.tipOf(n)).replace(/\n/g, '<br>')}</div>`)
          .linkColor(l => (touchesSelected(l) ? '#ffffff' : l.sameProvider ? SAME_PROVIDER_COLOR : l.reaction ? REACTION_COLORS[l.reaction] : '#7aa2d6'))
          .linkWidth(l => (l.reaction ? 0.3 + l.score * 2 : 0.4 + Math.log2(1 + l.weight)) * (touchesSelected(l) ? 1.8 : 1))
          .linkOpacity(0.45)
          .linkDirectionalParticles(l => (touchesSelected(l) ? 3 : 0))
          .linkDirectionalParticleWidth(2)
          .onNodeClick(n => selectNode(n))
          // Бібліотека визначає ціль кліку за останньою перевіркою наведення, яка виконується не щокадру,
          // тож швидкий клік чи дотик на сенсорному екрані (без наведення) може «влучити» у фон.
          // Тому для кліку по фону ще раз шукаємо вузол під точкою кліку.
          .onBackgroundClick(ev => {
            const n = nodeAt(ev.clientX, ev.clientY);
            if (n) selectNode(n); else cb.current.onSelect(null);
          })
          // після першої розкладки граф ще «розходиться», тож охоплюємо його вдруге, коли симуляція зупиниться
          .onEngineStop(() => {
            if (refitOnStop.current) { refitOnStop.current = false; g.zoomToFit(600, 60); }
          });
        const selectNode = (n: N) => {
          const dist = 140;
          const len = Math.hypot(n.x ?? 0, n.y ?? 0, n.z ?? 0);
          const pos = len < 1 ? { x: 0, y: 0, z: dist } : { x: n.x! * (1 + dist / len), y: n.y! * (1 + dist / len), z: n.z! * (1 + dist / len) };
          g.cameraPosition(pos, { x: n.x ?? 0, y: n.y ?? 0, z: n.z ?? 0 }, 800);
          cb.current.onSelect(n);
        };
        /** Вузол, чия куля на екрані накриває точку (clientX, clientY); найближчий до центру. */
        const nodeAt = (clientX: number, clientY: number): N | null => {
          if (!el.current) return null;
          const rect = el.current.getBoundingClientRect();
          const px = clientX - rect.left, py = clientY - rect.top;
          let best: N | null = null, bestD = Infinity;
          for (const n of g.graphData().nodes) {
            if (n.x === undefined || n.y === undefined || n.z === undefined) continue;
            const c = g.graph2ScreenCoords(n.x, n.y, n.z);
            const r = 4 * Math.cbrt(n.val * (n.id === cb.current.selectedId ? 2.5 : 1));
            // радіус кулі в пікселях: найбільша проєкція зсуву центру на r уздовж осей
            const rpx = Math.max(...[[r, 0, 0], [0, r, 0], [0, 0, r]].map(([dx, dy, dz]) => {
              const e = g.graph2ScreenCoords(n.x! + dx, n.y! + dy, n.z! + dz);
              return Math.hypot(e.x - c.x, e.y - c.y);
            }));
            const d = Math.hypot(c.x - px, c.y - py);
            if (d <= Math.max(rpx, 6) + 2 && d < bestD) { best = n; bestD = d; }
          }
          return best;
        };
        // відштовхування лише на коротких відстанях: окремі групи вузлів не розлітаються далеко одна від одної
        (g.d3Force('charge') as unknown as { distanceMax?: (d: number) => void } | undefined)?.distanceMax?.(160);
        labels.current = n => {
          const text = cb.current.labelOf(n);
          return (text ? textSprite(THREE, text, 4 * Math.cbrt(n.val)) : undefined) as never;
        };
        g.nodeThreeObject(labels.current);
        graph.current = g;
        const fit = () => el.current && g.width(el.current.clientWidth).height(el.current.clientHeight);
        fit();
        ro = new ResizeObserver(fit);
        ro.observe(el.current);
        setReady(true);
      })
      .catch(() => setFailed(true)); // напр., WebGL недоступний
    return () => {
      cancelled = true;
      clearTimeout(fitTimer.current);
      ro?.disconnect();
      graph.current?._destructor();
      graph.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Інший режим чи пост — камера знову охопить граф (ефект стоїть перед оновленням даних, щоб спрацювати в тому ж рендері)
  useEffect(() => { fitted.current = false; }, [fitKey]);

  // Нові дані: зберігаємо позиції вже відомих вузлів, щоб граф не «перестрибував»
  useEffect(() => {
    const g = graph.current;
    if (!g) return;
    const prev = new Map(g.graphData().nodes.map(n => [n.id, n]));
    const nodes = model.nodes.map(n => Object.assign(prev.get(n.id) ?? {}, n) as N);
    const links = model.links.map(l => ({ ...l }) as L);
    g.graphData({ nodes, links });
    // підписи залежать від даних (найновіший пост джерела): перебудовуємо їх разом з даними
    const label = labels.current;
    if (label) g.nodeThreeObject((n: N) => label(n));
    // камера охоплює граф, щойно розкладка трохи устоїться (а не після повної зупинки симуляції)
    if (fitted.current || !nodes.length) return;
    fitted.current = true;
    refitOnStop.current = true;
    clearTimeout(fitTimer.current);
    fitTimer.current = setTimeout(() => graph.current?.zoomToFit(600, 60), FIT_DELAY_MS);
  }, [model, ready]);

  // Колір (тік таймера, інша шкала) і підсвітка обраного вузла
  useEffect(() => {
    const g = graph.current;
    if (!g) return;
    g.nodeColor(n => cb.current.colorOf(n))
      .nodeVal(n => n.val * (n.id === cb.current.selectedId ? 2.5 : 1))
      .linkColor(g.linkColor())
      .linkWidth(g.linkWidth())
      .linkDirectionalParticles(g.linkDirectionalParticles());
  }, [colorKey, selectedId, ready]);

  if (failed) return <p className="err">Не вдалося запустити 3D-граф: браузер не підтримує WebGL.</p>;
  return <div ref={el} className="graph3d" />;
}
