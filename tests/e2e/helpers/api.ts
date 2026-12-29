// Shared API client, response types, and token resolution for Tengu tests.

import type { APIRequestContext } from '@playwright/test';
import { getMockTokens } from '../mock/tokens.mjs';

export const DEFAULT_BASE_URL = 'http://127.0.0.1:8512';

export function getBaseUrl(): string {
  return process.env.BASE_URL ?? DEFAULT_BASE_URL;
}

export function getApiUrl(): string {
  return process.env.API_URL ?? getBaseUrl();
}

export function isTargetingMock(): boolean {
  return new URL(getApiUrl()).origin === DEFAULT_BASE_URL;
}

export interface ApiFilters {
  p_from?: string;
  p_to?: string;
  p_species?: string;
  p_council?: string;
}

export interface SummaryResponse {
  sample_data: boolean;
  totals: {
    orders: number;
    open_orders: number;
    sites: number;
    sightings: number;
  };
  by_month: Array<{ month: string; orders: number; sightings: number }>;
  by_status: Array<{ status: string; orders: number }>;
  by_species: Array<{
    species_code: string;
    common_name: string;
    botanical_name: string;
    orders: number;
    sightings: number;
  }>;
  by_council: Array<{
    lga_code: string;
    lga_name: string;
    orders: number;
    open_orders: number;
    sites: number;
    sightings: number;
    gap: number | null;
  }>;
  work_logs: {
    logs: number;
    hours: number;
    by_activity: Array<{ activity: string; logs: number; hours: number }>;
  };
}

export interface WorkLogProperties {
  log_id: string;
  order_id: string;
  worked_on: string;
  month: string;
  activity: string;
  activity_name: string;
  people: number;
  hours: number;
  note: string;
  site_id: string;
  client_id: string;
  site_name: string;
  asset_type: string;
  lga_code: string;
  lga_name: string;
  species: string;
  operator: string;
}

export interface GeoJsonFeatureCollection<P = Record<string, unknown>> {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: {
      type: string;
      coordinates: unknown;
    };
    properties: P;
  }>;
}

export interface CouncilProperties {
  lga_code: string;
  lga_name: string;
  sightings: number;
  orders: number;
  open_orders: number;
  sites: number;
  gap: number | null;
}

export interface SightingProperties {
  sighting_id: string;
  species_code: string;
  common_name: string;
  observed_on: string;
  lga_code: string;
  lga_name: string;
  provider: string;
  licence: string;
  source_url: string;
}

export interface WorkOrderProperties {
  order_id: string;
  site_name: string;
  asset_type: string;
  lga_code: string;
  lga_name: string;
  scheduled_on: string;
  month: string;
  order_type: string;
  status: string;
  species: string;
  tasks: string;
  description: string;
  operator: string;
}

export function buildQueryString(filters: ApiFilters = {}): string {
  const params = new URLSearchParams();
  if (filters.p_from !== undefined) params.set('p_from', filters.p_from);
  if (filters.p_to !== undefined) params.set('p_to', filters.p_to);
  if (filters.p_species !== undefined) params.set('p_species', filters.p_species);
  if (filters.p_council !== undefined) params.set('p_council', filters.p_council);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function fetchGatewayText(
  request: APIRequestContext,
  fnName: string,
  filters: ApiFilters = {},
): Promise<string> {
  const url = `${getBaseUrl()}/api/rpc/${fnName}${buildQueryString(filters)}`;
  const res = await request.get(url);
  if (!res.ok()) {
    throw new Error(`GET ${url} failed with HTTP ${res.status()}`);
  }
  return await res.text();
}

export async function fetchGatewayJson<T>(
  request: APIRequestContext,
  fnName: string,
  filters: ApiFilters = {},
): Promise<T> {
  const text = await fetchGatewayText(request, fnName, filters);
  return JSON.parse(text) as T;
}

export function resolveTokens(): {
  partner?: string;
  expired?: string;
  cancelled?: string;
  unknownJti?: string;
  wrongSignature?: string;
  wrongRole?: string;
  fromMock: boolean;
} {
  const fromEnv = {
    partner: process.env.TENGU_PARTNER_TOKEN,
    expired: process.env.TENGU_EXPIRED_TOKEN,
    cancelled: process.env.TENGU_CANCELLED_TOKEN,
    unknownJti: process.env.TENGU_UNKNOWN_TOKEN,
    wrongSignature: process.env.TENGU_WRONG_SIGNATURE_TOKEN,
    wrongRole: process.env.TENGU_WRONG_ROLE_TOKEN,
  };

  if (isTargetingMock()) {
    const mock = getMockTokens();
    return {
      partner: fromEnv.partner ?? mock.partner,
      expired: fromEnv.expired ?? mock.expired,
      cancelled: fromEnv.cancelled ?? mock.cancelled,
      unknownJti: fromEnv.unknownJti ?? mock.unknownJti,
      wrongSignature: fromEnv.wrongSignature ?? mock.wrongSignature,
      wrongRole: fromEnv.wrongRole ?? mock.wrongRole,
      fromMock: true,
    };
  }

  return {
    ...fromEnv,
    fromMock: false,
  };
}

export function maxDecimalPlacesInCoords(coords: unknown): number {
  if (typeof coords === 'number') {
    const text = String(coords);
    const dot = text.indexOf('.');
    return dot === -1 ? 0 : text.length - dot - 1;
  }
  if (Array.isArray(coords)) {
    let max = 0;
    for (let i = 0; i < coords.length; i += 1) {
      const d = maxDecimalPlacesInCoords(coords[i]);
      if (d > max) max = d;
    }
    return max;
  }
  return 0;
}
