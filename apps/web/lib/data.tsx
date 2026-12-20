'use client';
// Спільні довідники (провайдери, типи реакцій, місця) для всіх сторінок.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type ApiProvider, type Meta } from './api';

interface Data { providers: ApiProvider[]; byId: Record<string, ApiProvider>; meta: Meta; error: string | null; ready: boolean }
const empty: Data = {
  providers: [], byId: {}, error: null, ready: false,
  meta: { reactions: {}, places: [], relatedWindowHours: 48, limits: { dashboardNameMax: 80, dashboardMaxProviders: 50, postsMaxLimit: 1000, postsMultiRangeMinutes: 30 } },
};
const Ctx = createContext<Data>(empty);

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(empty);
  useEffect(() => {
    Promise.all([api.providers(), api.meta()])
      .then(([providers, meta]) => setData({ providers, meta, byId: Object.fromEntries(providers.map(p => [p.id, p])), error: null, ready: true }))
      .catch(e => setData(d => ({ ...d, error: String(e.message || e), ready: true })));
  }, []);
  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}

export const useData = () => useContext(Ctx);

export const LANGS: Record<string, string> = { uk: 'Українська', en: 'Англійська', ru: 'Російська' };
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
