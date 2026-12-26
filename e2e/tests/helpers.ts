import { type APIRequestContext, expect, type Locator, type Page } from '@playwright/test';
import { TARGET_URL } from '../stack';

/** Registers a fresh user through the UI and waits for the dashboard. */
export async function registerUser(page: Page, name = 'E2E User') {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = 'E2ePassword123';
  await page.goto('/register');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/dashboard');
  return { name, email, password };
}

/** Sets what the fake target's /health returns. */
export async function setTarget(request: APIRequestContext, status: 200 | 503) {
  const res = await request.post(`${TARGET_URL}/__toggle?status=${status}`);
  expect(res.ok()).toBe(true);
  expect(await res.json()).toEqual({ status });
}

/**
 * Retries `check` after reloading `path` until it passes or `timeout` runs out. Live updates
 * (SSE) usually make the reload unnecessary; it keeps the test independent of them.
 */
export async function eventually(
  page: Page,
  path: string,
  check: () => Promise<void>,
  timeout: number,
) {
  await expect(async () => {
    await page.goto(path);
    await check();
  }).toPass({ timeout, intervals: [1_000, 2_000] });
}

/**
 * A table body row containing `text`. Matched by markup, not role: clickable rows in the app
 * use role="link", so they are not exposed as rows.
 */
export function tableRow(scope: Page | Locator, text: string | RegExp): Locator {
  return scope.locator('tbody tr').filter({ hasText: text });
}
