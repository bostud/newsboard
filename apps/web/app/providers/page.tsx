'use client';
import { useEffect, useMemo, useState } from 'react';
import { countryName, useData, LANGS } from '@/lib/data';
import { providerMatcher } from '@/lib/search';
import { ProviderIcon } from '@/components/ProviderIcon';

export default function ProvidersPage() {
  const { providers, error, ready, reloadProviders } = useData();
  const [q, setQ] = useState('');
  const found = useMemo(() => providers.filter(providerMatcher(q)), [providers, q]);
  // перелік завантажено раніше на іншій сторінці — стан збору міг змінитися
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready) reloadProviders(); }, []);
  return (
    <section>
      <h1>Провайдери новин</h1>
      <p className="muted">Новинні портали з RSS-стрічкою. Дані збираються лише з провайдерів, доданих хоча б до одного дашборда. Нове джерело додається одним рядком у <code>packages/core/src/providers.ts</code>.</p>
      {error && <p className="err">Сервер недоступний: {error}</p>}
      {!ready && <p className="muted">Завантаження…</p>}
      {providers.length > 0 && (
        <div className="row wrap provider-search">
          <input type="search" className="search" value={q} onChange={e => setQ(e.target.value)}
            placeholder="Назва, сайт, країна або мова" aria-label="Пошук провайдерів" maxLength={100} />
          <span className="muted small" role="status">{q.trim() ? `знайдено ${found.length} з ${providers.length}` : `усього ${providers.length}`} · збирається {found.filter(p => p.active).length}</span>
        </div>
      )}
      {providers.length > 0 && !found.length && <p className="muted">Нічого не знайдено.</p>}
      {found.length > 0 && (
        <div className="table-wrap"><table className="table">
          <thead><tr><th /><th>Назва</th><th>Мова</th><th>Країна</th><th>Стан збору</th></tr></thead>
          <tbody>
            {found.map(p => (
              <tr key={p.id}>
                <td><ProviderIcon provider={p} size={24} /></td>
                <td><a href={p.site} target="_blank" rel="noopener noreferrer">{p.name}</a></td>
                <td>{LANGS[p.lang] ?? p.lang}</td>
                <td>{countryName(p.country)}</td>
                <td>
                  {!p.active && <span className="muted">не збирається: немає в дашбордах</span>}
                  {p.active && p.status?.ok === true && <span className="ok">працює · {p.status.ingested} постів</span>}
                  {p.active && p.status?.ok === false && (
                    <span className="err" title={p.status.lastError ?? ''}>
                      помилка{(p.status.failures ?? 0) > 1 && <> {p.status.failures} рази поспіль</>}
                      {p.status.nextRun && <span className="muted"> · наступна спроба о {hhmm(p.status.nextRun)}</span>}
                    </span>
                  )}
                  {p.active && p.status?.ok == null && <span className="muted">очікує</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  );
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
