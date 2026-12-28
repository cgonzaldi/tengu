// Single source of page selectors for the Tengu end-to-end tests.
// Selectors find elements by visible label or ARIA role, as listed in docs/contract.md.

import type { Locator, Page } from '@playwright/test';

export type LayerLabel = 'Council areas' | 'Weed sightings' | 'Work orders' | 'Work logs';
export type FilterLabel = 'Client' | 'Site' | 'Works';
export type ChartLabel = 'Hours by site' | 'Hours by works' | 'Hours by month';

export class TenguPage {
  constructor(readonly page: Page) {}

  async open(): Promise<void> {
    await this.page.goto('/');
    // Tiles show a dash until the first data arrives.
    await this.tile('Work logs').filter({ hasText: /\d/ }).waitFor();
  }

  sampleDataLabel(): Locator {
    return this.page.getByText('Sample data', { exact: true });
  }

  map(): Locator {
    return this.page.getByTitle('Work logs map');
  }

  layerToggle(label: LayerLabel): Locator {
    return this.page.getByRole('checkbox', { name: label, exact: true });
  }

  filter(label: FilterLabel): Locator {
    return this.page.getByRole('combobox', { name: label, exact: true });
  }

  clearFilters(): Locator {
    return this.page.getByRole('button', { name: 'Clear filters' });
  }

  chart(label: ChartLabel): Locator {
    return this.page.getByRole('region', { name: label, exact: true });
  }

  bars(label: ChartLabel): Locator {
    return this.chart(label).getByRole('button');
  }

  tile(label: string): Locator {
    return this.page.getByLabel('Dashboard').getByRole('region', { name: label, exact: true });
  }

  async totals(): Promise<{ logs: number; hours: number; sites: number }> {
    const read = async (label: string) =>
      Number(((await this.tile(label).locator('strong').textContent()) ?? '').replaceAll(',', ''));
    return { logs: await read('Work logs'), hours: await read('Hours'), sites: await read('Sites') };
  }
}
