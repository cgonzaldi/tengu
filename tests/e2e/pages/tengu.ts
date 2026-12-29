// Single source of page selectors for the Tengu end-to-end tests.
// Selectors find elements by visible label or ARIA role.

import type { Locator, Page } from '@playwright/test';

export type TabLabel = 'Next work' | 'Species' | 'Work' | 'Weather';
export type FilterLabel = 'Client' | 'Site' | 'Works';

export class TenguPage {
  constructor(readonly page: Page) {}

  async open(tab: TabLabel = 'Next work'): Promise<void> {
    await this.page.goto('/');
    await this.tab(tab).click();
  }

  panel(): Locator {
    return this.page.getByRole('tabpanel');
  }

  label(): Locator {
    return this.page.getByText('Sample data', { exact: true });
  }

  tab(label: TabLabel): Locator {
    return this.page.getByRole('tab', { name: label, exact: true });
  }

  filter(label: FilterLabel): Locator {
    return this.page.getByRole('combobox', { name: label, exact: true });
  }

  clearFilters(): Locator {
    return this.page.getByRole('button', { name: 'Clear filters' });
  }

  section(label: string | RegExp): Locator {
    return this.panel().getByRole('region', { name: label });
  }

  bars(label: string | RegExp): Locator {
    return this.section(label).locator('button[data-key]');
  }

  items(label: string | RegExp): Locator {
    return this.section(label).getByRole('listitem').getByRole('button');
  }

  async tile(label: string): Promise<number> {
    const text = await this.panel().getByRole('group', { name: label, exact: true }).locator('strong').textContent();
    return Number((text ?? '').replace(/[^\d.-]/g, ''));
  }

  async totals(): Promise<{ logs: number; hours: number; sites: number }> {
    return { logs: await this.tile('Work logs'), hours: await this.tile('Hours'), sites: await this.tile('Sites') };
  }
}
