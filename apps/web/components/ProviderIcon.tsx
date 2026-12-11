'use client';
import { useState } from 'react';
import type { ApiProvider } from '@/lib/api';

/** Іконка провайдера: favicon сайту, а якщо її немає — перша літера назви. */
export function ProviderIcon({ provider, size = 28 }: { provider?: ApiProvider; size?: number }) {
  const [broken, setBroken] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const letter = (provider?.name ?? '?').slice(0, 1);
  return (
    <span className="ico" style={{ ['--s' as string]: `${size}px` }} title={provider?.name}>
      {provider && !broken && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={provider.icon} alt="" loading="lazy" style={{ opacity: loaded ? 1 : 0 }} onLoad={() => setLoaded(true)} onError={() => setBroken(true)} />
      )}
      {letter}
    </span>
  );
}
