'use client';
import { useData, LANGS } from '@/lib/data';
import { ProviderIcon } from '@/components/ProviderIcon';

export default function ProvidersPage() {
  const { providers, error, ready } = useData();
  return (
    <section>
      <h1>Провайдери новин</h1>
      <p className="muted">У MVP це новинні портали з RSS-стрічкою. Нове джерело додається одним рядком у <code>packages/core/src/providers.ts</code>.</p>
      {error && <p className="err">Сервер недоступний: {error}</p>}
      {!ready && <p className="muted">Завантаження…</p>}
      {providers.length > 0 && (
        <table className="table">
          <thead><tr><th /><th>Назва</th><th>Мова</th><th>Країна</th><th>Стан збору</th></tr></thead>
          <tbody>
            {providers.map(p => (
              <tr key={p.id}>
                <td><ProviderIcon provider={p} size={24} /></td>
                <td><a href={p.site} target="_blank" rel="noopener noreferrer">{p.name}</a></td>
                <td>{LANGS[p.lang] ?? p.lang}</td>
                <td>{p.country}</td>
                <td>
                  {p.status?.ok === true && <span className="ok">працює · {p.status.ingested} постів</span>}
                  {p.status?.ok === false && (
                    <span className="err" title={p.status.lastError ?? ''}>
                      помилка{(p.status.failures ?? 0) > 1 && <> {p.status.failures} рази поспіль</>}
                      {p.status.nextRun && <span className="muted"> · наступна спроба о {hhmm(p.status.nextRun)}</span>}
                    </span>
                  )}
                  {!p.status?.ok && p.status?.ok !== false && <span className="muted">очікує</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
