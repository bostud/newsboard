import { extractLocations, type Post } from '@news/core';
import type { FeedService } from './feed';

type Sample = [string, string, string, string];

// Демо-режим: наповнює сховище прикладовими постами і додає новий щохвилини,
// щоб інтерфейс можна було подивитися без доступу до справжніх RSS-стрічок.
const SAMPLES: Sample[] = [
  ['pravda', 'У Києві через атаку дронів пошкоджено енергетичний об’єкт, поранено 3 людини', 'Вночі дрони атакували енергетичну інфраструктуру Києва.', 'uk'],
  ['suspilne', 'Атака дронів на Київ: пошкоджено енергетичний об’єкт, 3 поранених', 'Про наслідки нічної атаки повідомила КМДА.', 'uk'],
  ['nv', 'Внаслідок атаки на Київ поранено 12 людей — соцмережі', 'Користувачі соцмереж пишуть про більшу кількість постраждалих.', 'uk'],
  ['ukrinform', 'У КМДА спростували фейк про знеструмлення всього Києва після атаки дронів', 'Інформація про повний блекаут не відповідає дійсності.', 'uk'],
  ['bbc-ua', 'Мер Києва прокоментував нічну атаку дронів на енергетику', 'Міський голова закликав мешканців зберігати спокій.', 'uk'],
  ['bbc-world', 'Drone attack damages energy facility in Kyiv, three injured', 'Officials in Kyiv said three people were injured.', 'en'],
  ['guardian-world', 'Kyiv energy facility hit in overnight drone strike', 'Ukrainian officials say three people were hurt.', 'en'],
  ['epravda', 'Уряд ухвалив програму підтримки фермерів Полтавщини на 2027 рік', 'Програма передбачає пільгові кредити.', 'uk'],
  ['eurointegration', 'Брюссель погодив новий пакет допомоги Україні', 'Рішення ухвалили міністри ЄС у Брюсселі.', 'uk'],
  ['dw-en', 'EU ministers in Brussels approve new aid package for Ukraine', 'The package was agreed in Brussels on Thursday.', 'en'],
  ['aljazeera', 'Ceasefire talks resume as aid trucks enter Gaza', 'Negotiators met again in Cairo.', 'en'],
  ['npr', 'Washington lawmakers debate new spending bill', 'The bill faces a vote next week.', 'en'],
  ['pravda', 'В Одесі відкрили новий пункт незламності', 'Пункт працюватиме цілодобово.', 'uk'],
  ['suspilne', 'Харків: у місті відновили рух тролейбусів', 'Рух відновили на трьох маршрутах.', 'uk'],
];

export async function seedDemo(feed: FeedService, { liveEveryMs = 60_000, providerIds = null as string[] | null } = {}) {
  const now = Date.now();
  // лише увімкнені провайдери (змінна PROVIDERS)
  const samples = providerIds ? SAMPLES.filter(s => providerIds.includes(s[0])) : SAMPLES;
  if (!samples.length) return () => {};
  const make = (s: Sample, i: number, t: number): Post => ({
    id: `d${String(i).padStart(4, '0')}${((t / 1000) | 0).toString(16)}`.slice(0, 16),
    providerId: s[0], title: s[1], summary: s[2], lang: s[3],
    url: `https://example.org/demo/${i}`, publishedAt: new Date(t).toISOString(), ingestedAt: new Date().toISOString(), categories: [],
    locations: extractLocations(`${s[1]} ${s[2]}`),
  });
  await feed.ingest(samples.map((s, i) => make(s, i, now - (samples.length - i) * 7 * 60_000)));
  let n = 0;
  const timer = setInterval(() => {
    const s = samples[n++ % samples.length];
    void feed.ingest([make([s[0], `${s[1]} (оновлено)`, s[2], s[3]], 1000 + n, Date.now())]);
  }, liveEveryMs);
  timer.unref();
  return () => clearInterval(timer);
}
