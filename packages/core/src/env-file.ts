// Підвантаження .env без зовнішніх залежностей. Уже задані змінні оточення не перезаписуються,
// тож справжнє оточення (Docker, хостинг) завжди має пріоритет над файлом.
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export function loadEnvFiles(paths: string[], env: Record<string, string | undefined> = process.env): string[] {
  const loaded: string[] = [];
  for (const p of paths) {
    if (!existsSync(p)) continue;
    for (const [k, v] of Object.entries(parseEnv(readFileSync(p, 'utf8')))) if (env[k] === undefined) env[k] = v;
    loaded.push(p);
  }
  return loaded;
}
