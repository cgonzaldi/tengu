import { defineConfig } from '@playwright/test';

const DEFAULT_BASE_URL = 'http://127.0.0.1:8512';
const baseURL = process.env.BASE_URL ?? DEFAULT_BASE_URL;
const apiURL = process.env.API_URL ?? baseURL;
const useMock =
  new URL(baseURL).origin === DEFAULT_BASE_URL ||
  new URL(apiURL).origin === DEFAULT_BASE_URL;

export default defineConfig({
  testDir: './specs',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  outputDir: './test-results',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  webServer: useMock
    ? {
        command: 'node mock/server.mjs',
        url: `${DEFAULT_BASE_URL}/api/rpc/summary`,
        reuseExistingServer: !process.env.CI,
        timeout: 15_000,
        stdout: 'ignore',
        stderr: 'pipe',
      }
    : undefined,
  projects: [
    {
      name: 'api',
      testMatch: /api\.spec\.ts/,
      use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 720 },
        video: 'off',
      },
    },
    {
      name: 'journeys',
      testMatch: /(journeys|map)\.spec\.ts/,
      use: {
        browserName: 'chromium',
        viewport: { width: 1920, height: 1080 },
        video: {
          mode: 'on',
          size: { width: 1920, height: 1080 },
        },
        launchOptions: {
          args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'], // the map needs WebGL
          slowMo: process.env.RECORD === '1' ? 150 : 0,
        },
      },
    },
  ],
});
