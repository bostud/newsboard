'use client';
// Тривимірний граф (3d-force-graph / three.js). Бібліотека вантажиться лише при відкритті вигляду.
import { useEffect, useRef, useState } from 'react';
import type { ForceGraph3DInstance, LinkObject, NodeObject } from '3d-force-graph';
import type { Line, Object3D } from 'three';
import {
  arcPoints, facesCamera, pinToSphere, REACTION_COLORS, SAME_PROVIDER_COLOR, sphereRadius,
  type GLink, type GModel, type GNode, type GraphLayout,
} from '@/lib/graph';

type N = NodeObject & GNode;
type L = LinkObject<N> & GLink;

const idOf = (end: unknown) => (typeof end === 'object' && end ? (end as N).id : end) as string;
/** Підпис-спрайт над вузлом (назва джерела): текст малюється на canvas і завжди повернутий до камери. */
function textSprite(THREE: typeof import('three'), text: string, nodeRadius: number, overlay = false) {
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
  // overlay — поверх усього (на сфері видимість підписів визначаємо самі, а глобус не має їх обрізати)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false, depthTest: !overlay, transparent: true }));
  if (overlay) sprite.renderOrder = 10;
  const h = 6;
  sprite.scale.set((canvas.width / canvas.height) * h, h, 1);
  sprite.position.y = nodeRadius + h;
  return sprite;
}

const FIT_DELAY_MS = 1500;
/** Відрізків у дузі зв’язку на сфері */
const ARC_SEGMENTS = 24;

/** Куля-«глобус» одиничного радіуса з сіткою паралелей і меридіанів (масштабується під радіус графа). */
function makeGlobe(THREE: typeof import('three')) {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.MeshBasicMaterial({ color: '#111a25' })));
  const pts: number[] = [];
  const ring = (at: (t: number) => [number, number, number]) => {
    for (let i = 0; i < 96; i++) pts.push(...at((i / 96) * 2 * Math.PI), ...at(((i + 1) / 96) * 2 * Math.PI));
  };
  const R = 1.003;
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = Math.sin((lat * Math.PI) / 180) * R, c = Math.cos((lat * Math.PI) / 180) * R;
    ring(t => [Math.cos(t) * c, y, Math.sin(t) * c]);
  }
  for (let lon = 0; lon < 180; lon += 30) {
    const a = (lon * Math.PI) / 180;
    ring(t => [Math.cos(t) * Math.cos(a) * R, Math.sin(t) * R, Math.cos(t) * Math.sin(a) * R]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  group.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#22344a' })));
  return group;
}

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
  /**
   * space — вільна 3D-розкладка; sphere — вузли лежать на поверхні кулі, зв’язки — дуги по ній, задня півкуля прихована.
   * Задається один раз: для іншої розкладки компонент перемонтовується (key).
   */
  layout?: GraphLayout;
}

export default function Graph3D({ model, colorOf, colorKey, tipOf, labelOf, selectedId, onSelect, fitKey, layout = 'space' }: Graph3DProps) {
  const sphere = layout === 'sphere';
  const radius = useRef(sphereRadius(model.nodes.length));
  const globe = useRef<Object3D | null>(null);
  const arcs = useRef(new WeakMap<L, Line>());
  /** Охопити граф камерою: у просторі — за рамкою вузлів, на сфері — всю кулю, не змінюючи напрям погляду */
  const fitView = useRef(() => {});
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
  const linkColorOf = (l: L) => (touchesSelected(l) ? '#ffffff' : l.sameProvider ? SAME_PROVIDER_COLOR : l.reaction ? REACTION_COLORS[l.reaction] : '#7aa2d6');
  /** Дуги на сфері — лінії в 1 px, тож вагу зв’язку передає непрозорість */
  const styleArc = (l: L) => {
    const line = arcs.current.get(l);
    if (!line) return;
    const m = line.material as import('three').LineBasicMaterial;
    m.color.set(linkColorOf(l));
    m.opacity = touchesSelected(l) ? 1 : Math.min(0.9, 0.3 + (l.reaction ? l.score : Math.log2(1 + l.weight) / 3) * 0.6);
  };

  useEffect(() => {
    let cancelled = false;
    let ro: ResizeObserver | undefined;
    let raf = 0;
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
          // на сфері вузли за обрієм не підписуємо: їх сховано кулею, але промінь наведення «бачить» їх крізь неї
          .nodeLabel(n => (visible(n) ? `<div class="g-tip">${esc(cb.current.tipOf(n)).replace(/\n/g, '<br>')}</div>` : ''))
          .linkColor(linkColorOf)
          .linkWidth(l => (l.reaction ? 0.3 + l.score * 2 : 0.4 + Math.log2(1 + l.weight)) * (touchesSelected(l) ? 1.8 : 1))
          .linkOpacity(0.45)
          .linkDirectionalParticles(l => (touchesSelected(l) ? 3 : 0))
          .linkDirectionalParticleWidth(2)
          .onNodeClick((n, ev) => {
            if (visible(n)) return selectNode(n);
            const hit = nodeAt(ev.clientX, ev.clientY);
            if (hit) selectNode(hit); else cb.current.onSelect(null);
          })
          // Бібліотека визначає ціль кліку за останньою перевіркою наведення, яка виконується не щокадру,
          // тож швидкий клік чи дотик на сенсорному екрані (без наведення) може «влучити» у фон.
          // Тому для кліку по фону ще раз шукаємо вузол під точкою кліку.
          .onBackgroundClick(ev => {
            const n = nodeAt(ev.clientX, ev.clientY);
            if (n) selectNode(n); else cb.current.onSelect(null);
          })
          // після першої розкладки граф ще «розходиться», тож охоплюємо його вдруге, коли симуляція зупиниться
          .onEngineStop(() => {
            if (refitOnStop.current) { refitOnStop.current = false; fitView.current(); }
          });
        /** На сфері — чи видно вузол з-за глобуса; у просторі видимі всі */
        // strict (для підписів) — центр вузла перед обрієм; інакше — з урахуванням висоти над глобусом і радіуса вузла
        const visible = (n: N, strict = false) => !sphere || facesCamera({ x: n.x ?? 0, y: n.y ?? 0, z: n.z ?? 0 }, g.camera().position,
          strict ? radius.current : radius.current - 1, strict ? 0 : 4 * Math.cbrt(n.val * (n.id === cb.current.selectedId ? 2.5 : 1)));
        const selectNode = (n: N) => {
          if (sphere) {
            // камера над вузлом, дивиться в центр кулі: обертання далі — навколо глобуса
            const len = Math.hypot(n.x ?? 0, n.y ?? 0, n.z ?? 0) || 1;
            const d = radius.current + Math.max(150, radius.current * 1.2);
            g.cameraPosition({ x: ((n.x ?? 0) / len) * d, y: ((n.y ?? 0) / len) * d, z: ((n.z ?? 1) / len) * d }, { x: 0, y: 0, z: 0 }, 800);
            cb.current.onSelect(n);
            return;
          }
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
            if (n.x === undefined || n.y === undefined || n.z === undefined || !visible(n)) continue;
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
        const sprites = new WeakMap<N, Object3D>();
        let simNodes: N[] = [];
        if (sphere) {
          globe.current = makeGlobe(THREE);
          globe.current.scale.setScalar(radius.current - 1);
          g.scene().add(globe.current);
          // вузли тримаються поверхні: сила проєктує їх на кулю й гасить радіальну швидкість,
          // а після кроку симуляції позиції ще раз ставляться точно на сферу
          const onSphere = Object.assign(() => { for (const n of simNodes) pinToSphere(n, radius.current); }, {
            initialize: (ns: N[]) => { simNodes = ns; },
          });
          g.d3Force('center', null)
            .d3Force('sphere', onSphere as never)
            // перетягування вирвало б вузол з поверхні
            .enableNodeDrag(false)
            .linkDirectionalParticles(0)
            .linkThreeObject(l => {
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((ARC_SEGMENTS + 1) * 3), 3));
              const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }));
              arcs.current.set(l, line);
              styleArc(l);
              return line;
            })
            .linkPositionUpdate((obj, { start, end }) => {
              const attr = (obj as Line).geometry.getAttribute('position') as import('three').BufferAttribute;
              arcPoints(start, end, radius.current + 0.5, ARC_SEGMENTS, attr.array as Float32Array);
              attr.needsUpdate = true;
              (obj as Line).geometry.computeBoundingSphere();
              return true;
            });
        } else {
          // відштовхування лише на коротких відстанях: окремі групи вузлів не розлітаються далеко одна від одної
          (g.d3Force('charge') as unknown as { distanceMax?: (d: number) => void } | undefined)?.distanceMax?.(160);
        }
        labels.current = n => {
          const text = cb.current.labelOf(n);
          const sprite = text ? textSprite(THREE, text, 4 * Math.cbrt(n.val), sphere) : undefined;
          if (sprite) { sprites.set(n, sprite); sprite.visible = visible(n, true); }
          return sprite as never;
        };
        if (sphere) {
          g.onEngineTick(() => { for (const n of simNodes) pinToSphere(n, radius.current); });
          // підписи вузлів за обрієм визирали б з-за краю кулі: щокадру ховаємо їх
          // (камера рухається і від миші, і в анімаціях, а вузли — у симуляції)
          const syncLabels = () => {
            for (const n of g.graphData().nodes) { const sp = sprites.get(n); if (sp) sp.visible = visible(n, true); }
            raf = requestAnimationFrame(syncLabels);
          };
          raf = requestAnimationFrame(syncLabels);
        }
        g.nodeThreeObject(labels.current);
        fitView.current = () => {
          if (!sphere) return void g.zoomToFit(600, 60);
          const cam = g.camera() as import('three').PerspectiveCamera;
          // дивимося на центральний пост, а без нього — на «центр мас» вузлів (якщо вони не рівномірно по всій кулі)
          const nodes = g.graphData().nodes;
          const focus = nodes.filter(x => x.center).length ? nodes.filter(x => x.center) : nodes;
          const dir = { x: 0, y: 0, z: 0 };
          for (const x of focus) {
            const l = Math.hypot(x.x ?? 0, x.y ?? 0, x.z ?? 0) || 1;
            dir.x += (x.x ?? 0) / l; dir.y += (x.y ?? 0) / l; dir.z += (x.z ?? 0) / l;
          }
          const at = Math.hypot(dir.x, dir.y, dir.z) > 0.25 * focus.length ? dir : cam.position;
          const len = Math.hypot(at.x, at.y, at.z) || 1;
          const half = (Math.min(cam.fov, (2 * Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) * 180) / Math.PI) * Math.PI) / 360;
          const d = (radius.current * 1.12) / Math.sin(half);
          g.cameraPosition({ x: (at.x / len) * d, y: (at.y / len) * d, z: (at.z / len) * d }, { x: 0, y: 0, z: 0 }, 600);
        };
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
      cancelAnimationFrame(raf);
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
    if (sphere) {
      radius.current = sphereRadius(nodes.length);
      globe.current?.scale.setScalar(radius.current - 1);
    }
    g.graphData({ nodes, links });
    // підписи залежать від даних (найновіший пост джерела): перебудовуємо їх разом з даними
    const label = labels.current;
    if (label) g.nodeThreeObject((n: N) => label(n));
    // камера охоплює граф, щойно розкладка трохи устоїться (а не після повної зупинки симуляції)
    if (fitted.current || !nodes.length) return;
    fitted.current = true;
    refitOnStop.current = true;
    clearTimeout(fitTimer.current);
    fitTimer.current = setTimeout(() => fitView.current(), FIT_DELAY_MS);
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
    if (sphere) for (const l of g.graphData().links) styleArc(l);
  }, [colorKey, selectedId, ready]);

  if (failed) return <p className="err">Не вдалося запустити 3D-граф: браузер не підтримує WebGL.</p>;
  return <div ref={el} className="graph3d" />;
}
