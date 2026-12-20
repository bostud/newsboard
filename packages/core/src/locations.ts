import type { Place } from './types';

// Невеликий довідник місць для MVP-шару «карта».
// keys — основи слів (без закінчень); exact — лише точний збіг слова.
export const places: Place[] = [
  { id: 'kyiv', name: 'Київ', lat: 50.45, lon: 30.52, keys: ['київ', 'києв', 'kyiv', 'kiev'] },
  { id: 'kharkiv', name: 'Харків', lat: 49.99, lon: 36.23, keys: ['харків', 'харков', 'kharkiv'] },
  { id: 'odesa', name: 'Одеса', lat: 46.48, lon: 30.72, keys: ['одес', 'odesa', 'odessa'] },
  { id: 'dnipro', name: 'Дніпро', lat: 48.46, lon: 35.05, keys: ['дніпр', 'dnipro'] },
  { id: 'lviv', name: 'Львів', lat: 49.84, lon: 24.03, keys: ['львів', 'львов', 'lviv'] },
  { id: 'zaporizhzhia', name: 'Запоріжжя', lat: 47.84, lon: 35.14, keys: ['запоріж', 'zaporizh'] },
  { id: 'kherson', name: 'Херсон', lat: 46.64, lon: 32.62, keys: ['херсон', 'kherson'] },
  { id: 'mykolaiv', name: 'Миколаїв', lat: 46.98, lon: 31.99, keys: ['миколаїв', 'миколаєв', 'mykolaiv'] },
  { id: 'donetsk', name: 'Донецьк', lat: 48.0, lon: 37.8, keys: ['донецьк', 'донеччин', 'donetsk'] },
  { id: 'luhansk', name: 'Луганськ', lat: 48.57, lon: 39.31, keys: ['луганськ', 'луганщин', 'luhansk'] },
  { id: 'sumy', name: 'Суми', lat: 50.91, lon: 34.8, keys: ['сумах', 'сумщин', 'сумськ', 'sumy'] },
  { id: 'chernihiv', name: 'Чернігів', lat: 51.49, lon: 31.29, keys: ['чернігів', 'чернігов', 'chernihiv'] },
  { id: 'poltava', name: 'Полтава', lat: 49.59, lon: 34.55, keys: ['полтав', 'poltava'] },
  { id: 'vinnytsia', name: 'Вінниця', lat: 49.23, lon: 28.47, keys: ['вінниц', 'vinnytsia'] },
  { id: 'crimea', name: 'Крим', lat: 45.0, lon: 34.1, keys: ['крим', 'криму', 'кримі', 'crimea', 'crimean'], exact: true },
  { id: 'ukraine', name: 'Україна', lat: 49.0, lon: 31.4, keys: ['україн', 'ukrain'] },
  { id: 'moscow', name: 'Москва', lat: 55.76, lon: 37.62, keys: ['москв', 'moscow'] },
  { id: 'russia', name: 'Росія', lat: 61.5, lon: 90.0, keys: ['росі', 'рф', 'russia'] },
  { id: 'warsaw', name: 'Варшава', lat: 52.23, lon: 21.01, keys: ['варшав', 'warsaw'] },
  { id: 'poland', name: 'Польща', lat: 52.0, lon: 19.4, keys: ['польщ', 'польськ', 'poland', 'polish'] },
  { id: 'berlin', name: 'Берлін', lat: 52.52, lon: 13.4, keys: ['берлін', 'berlin'] },
  { id: 'germany', name: 'Німеччина', lat: 51.2, lon: 10.4, keys: ['німеччин', 'germany', 'german'] },
  { id: 'brussels', name: 'Брюссель', lat: 50.85, lon: 4.35, keys: ['брюссел', 'brussels'] },
  { id: 'london', name: 'Лондон', lat: 51.51, lon: -0.13, keys: ['лондон', 'london'] },
  { id: 'paris', name: 'Париж', lat: 48.86, lon: 2.35, keys: ['париж', 'paris'] },
  { id: 'washington', name: 'Вашингтон', lat: 38.9, lon: -77.04, keys: ['вашингтон', 'washington'] },
  { id: 'usa', name: 'США', lat: 39.8, lon: -98.6, keys: ['сша', 'америк', 'united states', 'u.s.'] },
  { id: 'china', name: 'Китай', lat: 35.0, lon: 103.0, keys: ['китай', 'китаї', 'china', 'chinese'] },
  { id: 'israel', name: 'Ізраїль', lat: 31.5, lon: 34.9, keys: ['ізраїл', 'israel'] },
  { id: 'gaza', name: 'Газа', lat: 31.42, lon: 34.36, keys: ['газа', 'газі', 'gaza'], exact: true },
  { id: 'iran', name: 'Іран', lat: 32.4, lon: 53.7, keys: ['іран', 'iran'] },
];

const WORD = /[\p{L}.]+/gu;

/** Чи збігається слово (у нижньому регістрі) з основою key. */
const stemHit = (w: string, k: string) =>
  // коротка основа має збігатися з початком слова й не бути частиною довшого слова
  k.length <= 3 ? w === k || (w.startsWith(k) && w.length <= k.length + 3) : w.startsWith(k);

/**
 * Місця, згадані в тексті, і слова, за якими їх знайдено (як вони написані в тексті, без повторів),
 * у порядку довідника: { kyiv: ['Києві'], ... }.
 */
export function locationMatches(s: string): Record<string, string[]> {
  const lower = s.toLowerCase();
  const words: string[] = s.match(WORD) ?? [];
  const out: Record<string, string[]> = {};
  for (const p of places) {
    const found = new Map<string, string>();
    const add = (w: string, k: string) => {
      // крапка в кінці — частіше розділовий знак, ніж частина слова (крім ключів на кшталт «u.s.»)
      const shown = k.endsWith('.') ? w : w.replace(/\.+$/, '');
      if (!found.has(shown.toLowerCase())) found.set(shown.toLowerCase(), shown);
    };
    for (const w of words) {
      const lw = w.toLowerCase();
      const k = p.keys.find(k => !k.includes(' ') && (p.exact ? lw === k : stemHit(lw, k)));
      if (k) add(w, k);
    }
    for (const k of p.exact ? [] : p.keys.filter(k => k.includes(' '))) {
      const at = lower.indexOf(k);
      if (at >= 0) add(s.slice(at, at + k.length), k);
    }
    if (found.size) out[p.id] = [...found.values()];
  }
  return out;
}

export function extractLocations(s: string): string[] {
  return Object.keys(locationMatches(s));
}

export const placeById: Record<string, Place> = Object.fromEntries(places.map(p => [p.id, p]));
