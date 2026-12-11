// Примітивна обробка тексту для MVP. На етапі 2 її замінять ембединги з Python-сервісу.
const STOP = new Set(`
і й та а але або що як це цей ця ці той те ті на в у з зі із до від по за під над про для при через після між
не ні так вже ще також бо коли де хто чи його її їх він вона вони ми ви я був була було були буде будуть є
року році роки сьогодні вчора заявив заявила повідомляє повідомив новини новина
и во с со к ко от о об после нет уже еще также что как это
the a an and or but of to in on at for from by with about as is are was were be been it its this that these
those he she they we you i his her their our has have had will would said says new news after over into
`.split(/\s+/).filter(Boolean));

/** Грубий «стемінг»: обрізаємо закінчення, щоб «Києві/Києва», «дрони/дронів» збігалися. */
export function stem(w: string): string {
  if (/^\d+$/.test(w) || w.length <= 4) return w;
  return w.slice(0, w.length <= 6 ? 4 : 5);
}

export function tokens(s: string): string[] {
  return (s.toLowerCase().normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(w => w.length > 2 && !STOP.has(w))
    .map(stem);
}

export function numbers(s: string): Set<string> {
  return new Set((s.match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => n.replace(',', '.')));
}

export function stripHtml(s: string): string {
  return s
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Вгадує мову за абеткою, якщо стрічка її не вказує. */
export function guessLang(s: string, fallback: string): string {
  const cyr = (s.match(/[Ѐ-ӿ]/g) ?? []).length;
  const lat = (s.match(/[A-Za-z]/g) ?? []).length;
  if (cyr > lat) return /[іїєґ]/i.test(s) ? 'uk' : fallback === 'uk' ? 'uk' : 'ru';
  if (lat > 0) return 'en';
  return fallback;
}
