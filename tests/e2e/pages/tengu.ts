// Single source of page selectors for Tengu end-to-end tests.
// When the real GeoLibre page replaces the mock page, only this file should need to change.
// Selectors locate elements by visible label or ARIA role, as specified in docs/contract.md.

import type { Locator, Page } from '@playwright/test';

export type LayerLabel = 'Council areas' | 'Weed sightings' | 'Work orders' | 'Work logs';
export type TileLabel = 'Orders' | 'Open orders' | 'Sites' | 'Sightings';

export class TenguPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async open(): Promise<void> {
    await this.page.goto('/');
    await this.sampleDataLabel().waitFor({ state: 'visible' });
    await this.map().waitFor({ state: 'visible' });
    // Tiles show a dash until the first data arrives.
    await this.tileRegion('Orders').filter({ hasText: /\d/ }).waitFor({ state: 'visible' });
  }

  // Always-visible indicator
  sampleDataLabel(): Locator {
    return this.page.getByText('Sample data', { exact: true });
  }

  // The real page holds GeoLibre in a titled frame. The mock draws an SVG with the same name.
  map(): Locator {
    const name = /council areas, weed sightings, work orders and work logs map/i;
    return this.page.getByTitle(name).or(this.page.getByRole('img', { name }));
  }

  // Layer toggles
  layerToggle(label: LayerLabel): Locator {
    return this.page.getByLabel(label, { exact: true });
  }

  // Filter selectors
  speciesSelect(): Locator {
    return this.page.getByLabel('Species', { exact: true });
  }

  councilSelect(): Locator {
    return this.page.getByLabel('Council', { exact: true });
  }

  // Dashboard tiles
  tileRegion(label: TileLabel): Locator {
    return this.page.getByRole('region', { name: label, exact: true });
  }

  async readTileValue(label: TileLabel): Promise<number> {
    const region = this.tileRegion(label);
    const text = (await region.textContent()) ?? '';
    const match = text.replaceAll(',', '').match(/-?\d+/);
    if (!match) {
      throw new Error(`Could not read numeric value from tile "${label}": "${text}"`);
    }
    return Number(match[0]);
  }

  async readAllTiles(): Promise<{
    orders: number;
    open_orders: number;
    sites: number;
    sightings: number;
  }> {
    return {
      orders: await this.readTileValue('Orders'),
      open_orders: await this.readTileValue('Open orders'),
      sites: await this.readTileValue('Sites'),
      sightings: await this.readTileValue('Sightings'),
    };
  }

  // Charts
  ordersByMonthChart(): Locator {
    return this.page.getByRole('region', { name: 'Orders by month', exact: true });
  }

  ordersByStatusChart(): Locator {
    return this.page.getByRole('region', { name: 'Orders by status', exact: true });
  }

  hoursByActivityChart(): Locator {
    return this.page.getByRole('region', { name: 'Hours by activity', exact: true });
  }

  // Gap comparison
  gapSectionText(): Locator {
    return this.page.getByText(/gap is illustrative/i);
  }

  gapTable(): Locator {
    return this.page.getByRole('table', { name: /gap comparison/i });
  }

  gapHighlight(): Locator {
    return this.page.getByText(/highest illustrative gap/i);
  }

  // Filter actions
  async selectSpecies(commonNameOrCode: string): Promise<void> {
    await this.speciesSelect().selectOption({ label: commonNameOrCode });
  }

  async selectCouncil(councilName: string): Promise<void> {
    await this.councilSelect().selectOption({ label: councilName });
  }

  async clearSpecies(): Promise<void> {
    await this.speciesSelect().selectOption({ value: '' });
  }

  async clearCouncil(): Promise<void> {
    await this.councilSelect().selectOption({ value: '' });
  }

  async availableSpeciesLabels(): Promise<string[]> {
    const options = await this.speciesSelect().locator('option').allTextContents();
    return options.filter((label) => !/^all\b/i.test(label.trim()));
  }

  async availableCouncilLabels(): Promise<string[]> {
    const options = await this.councilSelect().locator('option').allTextContents();
    return options.filter((label) => !/^all\b/i.test(label.trim()));
  }
}
