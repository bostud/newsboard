'use client';
import type { ReactNode } from 'react';
import { clientConfig } from '@/lib/config';
import { fmtRange, LAYOUTS, PALETTES, RANGES, type GraphLayout, type Palette } from '@/lib/graph';
import { usePref } from '@/lib/hooks';

export const TICKS = [10, 20, 30, 60] as const;
const PALETTE_IDS = Object.keys(PALETTES) as Palette[];
const pick = <T extends number>(list: readonly T[], v: number, def: T): T => ((list as readonly number[]).includes(v) ? (v as T) : def);

/**
 * Налаштування кольору, що зберігаються між візитами.
 * scope: 'dashboard' — колір = скільки минуло від найновішого поста вузла;
 *        'post' — колір = різниця в часі з обраним постом (окремий діапазон, типово 30 хв).
 */
export function useGraphPrefs(scope: 'dashboard' | 'post') {
  const defRange = scope === 'dashboard' ? pick(RANGES, clientConfig.graph.rangeMinutes, 360) : 30;
  const [palette, setPalette] = usePref<Palette>('graph.palette', 'spectrum', PALETTE_IDS);
  const [tick, setTick] = usePref<number>('graph.tick', pick(TICKS, clientConfig.graph.tickSeconds, 10), TICKS);
  const [range, setRange] = usePref<number>(`graph.${scope}.range`, defRange, RANGES);
  // розкладка спільна для графа дашборда і графа зв’язків поста
  const [layout, setLayout] = usePref<GraphLayout>('graph.layout', 'space', LAYOUTS);
  return { scope, palette, setPalette, tick, setTick, range, setRange, rangeMs: range * 60_000, layout, setLayout };
}

type Prefs = ReturnType<typeof useGraphPrefs>;

export function GraphControls({ prefs, children }: { prefs: Prefs; children?: ReactNode }) {
  return (
    <div className="toolbar row wrap graph-controls">
      <div className="seg" role="tablist" aria-label="Розкладка графа">
        {([['space', 'Простір', 'Вільна 3D-розкладка'], ['sphere', 'Сфера', 'Вузли на поверхні кулі: видно лише передню півкулю, обертайте кулю мишею']] as const).map(([l, label, title]) => (
          <button key={l} role="tab" title={title} aria-selected={prefs.layout === l} className={prefs.layout === l ? 'on' : ''} onClick={() => prefs.setLayout(l)}>{label}</button>
        ))}
      </div>
      {children}
      <label>Шкала:{' '}
        <select value={prefs.palette} onChange={e => prefs.setPalette(e.target.value as Palette)}>
          {PALETTE_IDS.map(id => <option key={id} value={id}>{PALETTES[id].label}</option>)}
        </select>
      </label>
      <label>Діапазон:{' '}
        <select value={prefs.range} onChange={e => prefs.setRange(Number(e.target.value))}>
          {RANGES.map(m => <option key={m} value={m}>{fmtRange(m)}</option>)}
        </select>
      </label>
      {prefs.scope === 'dashboard' && (
        <label>Оновлювати колір кожні{' '}
          <select value={prefs.tick} onChange={e => prefs.setTick(Number(e.target.value))}>
            {TICKS.map(t => <option key={t} value={t}>{t} с</option>)}
          </select>
        </label>
      )}
      <Legend prefs={prefs} />
    </div>
  );
}

/** Легенда: від найяскравішого (найближче в часі) до межі діапазону. */
function Legend({ prefs }: { prefs: Prefs }) {
  const near = prefs.scope === 'dashboard' ? 'щойно' : 'та сама мить';
  const hint = prefs.scope === 'dashboard'
    ? 'Колір вузла — скільки часу минуло від його найновішого поста'
    : 'Колір вузла — наскільки близько в часі пост до обраного (раніше чи пізніше)';
  return (
    <div className="legend" title={hint}>
      <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${PALETTES[prefs.palette].stops.join(', ')})` }} />
      <div className="legend-marks">
        <span style={{ left: '0%' }}>{near}</span>
        <span style={{ left: '50%' }}>{prefs.scope === 'post' ? '±' : ''}{fmtRange(prefs.range / 2)}</span>
        <span style={{ left: '100%' }}>{prefs.scope === 'post' ? '±' : ''}{fmtRange(prefs.range)}{prefs.scope === 'post' ? '' : '+'}</span>
      </div>
    </div>
  );
}
