// Recording pause helper. Applies pauses only when RECORD=1 so normal test runs stay fast.

import type { Page } from '@playwright/test';

export function isRecording(): boolean {
  return process.env.RECORD === '1';
}

export async function pause(page: Page, ms = 1200): Promise<void> {
  if (isRecording()) {
    await page.waitForTimeout(ms);
  }
}
