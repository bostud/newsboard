// Рейтинги: 5 зірочок = 1 бал, крок 0,2; один користувач дає дашборду не більше 1 бала.
export const STARS = [1, 2, 3, 4, 5];

const number = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });
export const fmtPoints = (points: number) => number.format(points);
/** Бали однієї оцінки: «0 балів», «0,6 бала», «1 бал» */
export const starsPoints = (stars: number) => {
  const points = stars / STARS.length;
  return `${fmtPoints(points)} ${points === 0 ? 'балів' : points === 1 ? 'бал' : 'бала'}`;
};

const rules = new Intl.PluralRules('uk');
/** «1 оцінка», «3 оцінки», «5 оцінок» */
export const count = (n: number, one: string, few: string, many: string) => {
  const rule = rules.select(n);
  return `${n} ${rule === 'one' ? one : rule === 'few' ? few : many}`;
};

/** Місце в переліку, впорядкованому за балами; за однакових балів місце спільне. */
export function places(points: number[]): number[] {
  const out: number[] = [];
  points.forEach((p, i) => out.push(i > 0 && p === points[i - 1] ? out[i - 1] : i + 1));
  return out;
}
