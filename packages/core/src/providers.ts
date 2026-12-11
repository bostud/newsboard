import type { Provider } from './types';

// Перелік RSS-провайдерів новин для MVP. Новий портал = один рядок.
// Адреси стрічок варто перевіряти: сайти час від часу їх змінюють.
export const providers: Provider[] = [
  { id: 'pravda', name: 'Українська правда', url: 'https://www.pravda.com.ua/rss/view_news/', site: 'https://www.pravda.com.ua', lang: 'uk', country: 'UA', kind: 'rss' },
  { id: 'epravda', name: 'Економічна правда', url: 'https://www.epravda.com.ua/rss/', site: 'https://www.epravda.com.ua', lang: 'uk', country: 'UA', kind: 'rss' },
  { id: 'eurointegration', name: 'Європейська правда', url: 'https://www.eurointegration.com.ua/rss/', site: 'https://www.eurointegration.com.ua', lang: 'uk', country: 'UA', kind: 'rss' },
  { id: 'ukrinform', name: 'Укрінформ', url: 'https://www.ukrinform.ua/rss/block-lastnews', site: 'https://www.ukrinform.ua', lang: 'uk', country: 'UA', kind: 'rss' },
  { id: 'suspilne', name: 'Суспільне Новини', url: 'https://suspilne.media/rss/all.rss', site: 'https://suspilne.media', lang: 'uk', country: 'UA', kind: 'rss' },
  { id: 'nv', name: 'НВ', url: 'https://nv.ua/ukr/rss/all.xml', site: 'https://nv.ua', lang: 'uk', country: 'UA', kind: 'rss' },
  { id: 'bbc-ua', name: 'BBC News Україна', url: 'https://feeds.bbci.co.uk/ukrainian/rss.xml', site: 'https://www.bbc.com/ukrainian', lang: 'uk', country: 'GB', kind: 'rss' },
  { id: 'bbc-world', name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', site: 'https://www.bbc.com/news/world', lang: 'en', country: 'GB', kind: 'rss' },
  { id: 'guardian-world', name: 'The Guardian — World', url: 'https://www.theguardian.com/world/rss', site: 'https://www.theguardian.com/world', lang: 'en', country: 'GB', kind: 'rss' },
  { id: 'aljazeera', name: 'Al Jazeera English', url: 'https://www.aljazeera.com/xml/rss/all.xml', site: 'https://www.aljazeera.com', lang: 'en', country: 'QA', kind: 'rss' },
  { id: 'dw-en', name: 'DW — English', url: 'https://rss.dw.com/rdf/rss-en-all', site: 'https://www.dw.com/en', lang: 'en', country: 'DE', kind: 'rss' },
  { id: 'npr', name: 'NPR News', url: 'https://feeds.npr.org/1001/rss.xml', site: 'https://www.npr.org', lang: 'en', country: 'US', kind: 'rss' },
];

export const providerById: Record<string, Provider> = Object.fromEntries(providers.map(p => [p.id, p]));

export function providerIcon(p: Pick<Provider, 'site'>): string {
  return `https://${new URL(p.site).hostname}/favicon.ico`;
}

// Готові дашборди, які бачать усі на «Порталі».
export const presetDashboards = [
  { id: 'preset-ua', name: 'Українські медіа', providers: ['pravda', 'ukrinform', 'suspilne', 'nv', 'bbc-ua'] },
  { id: 'preset-world', name: 'Світові медіа', providers: ['bbc-world', 'guardian-world', 'aljazeera', 'dw-en', 'npr'] },
  { id: 'preset-compare', name: 'Україна і світ: порівняння', providers: ['pravda', 'suspilne', 'bbc-ua', 'bbc-world', 'guardian-world'] },
];
