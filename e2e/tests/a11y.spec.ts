import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { TARGET_HEALTH_URL } from '../stack';
import { eventually, registerUser, setTarget, tableRow } from './helpers';

/**
 * Spec accessibility pass: axe on the main pages, 0 serious (or critical) violations, for WCAG 2.0/2.1
 * A and AA rules, in light and dark themes. Soft assertions, so one run lists every page's
 * violations; the full axe output is attached to the report.
 */
const BLOCKING = new Set(['serious', 'critical']);

async function expectNoSeriousViolations(page: Page, label: string) {
  // Let entry animations and late renders settle before scanning.
  await page.waitForLoadState('networkidle');
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const blocking = violations
    .filter((v) => BLOCKING.has(v.impact ?? ''))
    .map((v) => ({
      rule: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} :: ${n.failureSummary}`),
    }));
  if (blocking.length > 0) {
    // Full axe output in the Playwright report (CI uploads it as an artifact).
    await test.info().attach(`axe ${label}`, {
      body: JSON.stringify(violations, null, 2),
      contentType: 'application/json',
    });
  }
  expect.soft(blocking, `${label}: ${JSON.stringify(blocking, null, 2)}`).toEqual([]);
}

test.describe('accessibility (axe)', () => {
  test('public pages', async ({ page }) => {
    for (const path of ['/login', '/register']) {
      await page.goto(path);
      await expectNoSeriousViolations(page, path);
    }
  });

  test('app pages, light and dark', async ({ page, request }) => {
    test.setTimeout(180_000);
    await setTarget(request, 200);
    await registerUser(page);

    // Data so pages show tables, charts and an incident instead of empty states.
    const created = await page.request.post('/api/monitors', {
      data: { name: 'A11y target', url: TARGET_HEALTH_URL, intervalSeconds: 5 },
    });
    expect(created.status(), await created.text()).toBe(201);
    const monitor = (await created.json()) as { id: string };
    await page.request.post('/api/alerts/channels', {
      data: { type: 'EMAIL', name: 'On-call', destination: 'oncall@example.com' },
    });

    await setTarget(request, 503);
    let incidentPath = '';
    await eventually(
      page,
      '/incidents',
      async () => {
        const row = tableRow(page, 'A11y target');
        await expect(row).toBeVisible({ timeout: 2_000 });
        await row.click();
        await page.waitForURL(/\/incidents\/[0-9a-f-]{36}$/, { timeout: 5_000 });
        incidentPath = new URL(page.url()).pathname;
      },
      30_000,
    );
    await setTarget(request, 200);

    const me = await (await page.request.get('/api/auth/me')).json();
    const pages = [
      '/dashboard',
      '/monitors',
      '/monitors/new',
      `/monitors/${monitor.id}`,
      `/monitors/${monitor.id}/edit`,
      '/incidents',
      incidentPath,
      '/alerts',
      '/settings',
      `/status/${me.workspace.slug}`,
    ];

    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => localStorage.setItem('theme', t), theme);
      for (const path of pages) {
        await page.goto(path);
        await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`));
        await expectNoSeriousViolations(page, `${path} (${theme})`);
      }
    }
  });
});
