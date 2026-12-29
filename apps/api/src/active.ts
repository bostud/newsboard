import { presetDashboards } from '@news/core';
import type { Repo } from './repo';

/** Провайдери, додані хоча б до одного дашборда: готового (їх бачать усі) або створеного користувачем. */
export async function activeProviderIds(repo: Pick<Repo, 'dashboardProviderIds'>): Promise<Set<string>> {
  return new Set([...presetDashboards.flatMap(d => d.providers), ...await repo.dashboardProviderIds()]);
}
