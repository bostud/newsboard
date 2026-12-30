'use client';
// Спільні довідники (провайдери, типи реакцій, місця) для всіх сторінок.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type ApiProvider, type Meta } from './api';

interface Data {
  providers: ApiProvider[]; byId: Record<string, ApiProvider>; meta: Meta; error: string | null; ready: boolean;
  /** Перечитати провайдерів: стан збору змінюється, поки портал відкрито */
  reloadProviders: () => void;
}
const empty: Data = {
  providers: [], byId: {}, error: null, ready: false, reloadProviders: () => {},
  meta: { reactions: {}, places: [], relatedWindowHours: 48, limits: { dashboardNameMax: 80, dashboardMaxProviders: 50, catchersMax: 30, postsMaxLimit: 1000, postsMultiRangeMinutes: 30, personLinksDays: 14 } },
};
const Ctx = createContext<Data>(empty);

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(empty);
  useEffect(() => {
    Promise.all([api.providers(), api.meta()])
      .then(([providers, meta]) => setData(d => ({ ...d, ...index(providers), meta, error: null, ready: true })))
      .catch(e => setData(d => ({ ...d, error: String(e.message || e), ready: true })));
  }, []);
  const reloadProviders = useCallback(() => {
    // не вдалося — лишається попередній перелік
    api.providers().then(providers => setData(d => ({ ...d, ...index(providers) }))).catch(() => {});
  }, []);
  const value = useMemo(() => ({ ...data, reloadProviders }), [data, reloadProviders]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const index = (providers: ApiProvider[]) => ({ providers, byId: Object.fromEntries(providers.map(p => [p.id, p])) });

export const useData = () => useContext(Ctx);

export const LANGS: Record<string, string> = {
  uk: 'Українська', en: 'Англійська', ru: 'Російська', de: 'Німецька', fr: 'Французька', es: 'Іспанська', it: 'Італійська', pt: 'Португальська',
  nl: 'Нідерландська', pl: 'Польська', cs: 'Чеська', sk: 'Словацька', hu: 'Угорська', ro: 'Румунська', lt: 'Литовська', sv: 'Шведська', no: 'Норвезька', da: 'Данська',
};
const regions = new Intl.DisplayNames(['uk'], { type: 'region', style: 'short' });
/** Назва країни українською за кодом ISO; невідомий код показується як є (провайдери з PROVIDERS_FILE). */
export const countryName = (code: string) => { try { return regions.of(code) ?? code; } catch { return code; } };
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const percent = new Intl.NumberFormat('uk-UA', { style: 'percent', maximumFractionDigits: 1 });
/** Частка 0–1 як відсоток; ненульова, але дрібна — «<0,1 %», а не «0 %» */
export const fmtShare = (x: number) => (x > 0 && x < 0.001 ? `<${percent.format(0.001)}` : percent.format(x));
