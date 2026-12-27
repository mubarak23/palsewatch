import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { TARGET_HEALTH_URL } from '../stack';
import { eventually, registerUser, setTarget, tableRow } from './helpers';

/**
 * Mobile polish pass: every page at 375 px (iPhone SE / mini width) with real, long data.
 * - the page never scrolls sideways and nothing sticks out of the viewport;
 * - tables fit without their own horizontal scroll (lower-priority columns hide instead);
 * - tap targets pass axe's `target-size` rule (WCAG 2.5.8: 24x24 px or enough spacing).
 * Soft assertions, so one run lists every page's problems.
 * LAYOUT_SHOTS_DIR=/some/dir saves a full-page screenshot of each page for a visual review.
 */
const SHOTS = process.env.LAYOUT_SHOTS_DIR;

async function findOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const vw = document.documentElement.clientWidth;
    const describe = (el: Element) => {
      const cls =
        typeof el.className === 'string' && el.className
          ? `.${el.className.trim().split(/\s+/).slice(0, 4).join('.')}`
          : '';
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `${el.tagName.toLowerCase()}${cls} "${text}"`;
    };
    const visible = (el: Element) => {
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none') return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    // Nearest ancestor that scrolls or clips horizontally; content poking out of it is cut off
    // or makes it scroll sideways. Tables and code blocks are meant to scroll (tables are
    // checked separately below).
    const clipBox = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflowX !== 'visible') return p;
      }
      return null;
    };
    const SCROLLERS = '[data-slot="table-container"], pre';

    if (document.documentElement.scrollWidth > vw + 1) {
      problems.push(`page is ${document.documentElement.scrollWidth}px wide at ${vw}px`);
    }

    const reported: Element[] = [];
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      if (!visible(el) || el.closest('.sr-only')) continue;
      const box = clipBox(el);
      if (box?.closest(SCROLLERS)) continue;
      const r = el.getBoundingClientRect();
      const limit = box ? box.getBoundingClientRect() : { left: 0, right: vw };
      if (r.right <= limit.right + 1 && r.left >= limit.left - 1) continue;
      if (reported.some((p) => p.contains(el))) continue; // outermost offender only
      reported.push(el);
      const where = box ? ` (outside ${describe(box)})` : '';
      problems.push(
        `${describe(el)} spans ${Math.round(r.left)}..${Math.round(r.right)}px${where}`,
      );
    }

    for (const box of Array.from(document.querySelectorAll('[data-slot="table-container"]'))) {
      if (visible(box) && box.scrollWidth > box.clientWidth + 1) {
        problems.push(
          `table scrolls sideways (${box.scrollWidth}px in ${box.clientWidth}px): ${describe(box)}`,
        );
      }
    }
    return problems;
  });
}

async function check(page: Page, label: string) {
  await page.waitForLoadState('networkidle');
  // Measure settled layouts: sheets and dialogs slide in, which reads as overflow mid-way.
  // Infinite ones (live dot, skeleton pulse) never finish and are skipped.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity,
      ),
  );
  if (SHOTS) {
    // Full-page shots stretch the viewport, which distorts fixed overlays: shoot those as seen.
    const overlay = (await page.locator('[role=dialog], [role=menu]').count()) > 0;
    await page.screenshot({
      path: `${SHOTS}/${label.replace(/[^a-z0-9]+/gi, '_')}.png`,
      fullPage: !overlay,
    });
  }
  const overflow = await findOverflow(page);
  expect.soft(overflow, `${label}: ${JSON.stringify(overflow, null, 2)}`).toEqual([]);

  const { violations } = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
  const targets = violations.flatMap((v) =>
    v.nodes.map((n) => `${n.target.join(' ')} :: ${n.failureSummary}`),
  );
  expect.soft(targets, `${label}: ${JSON.stringify(targets, null, 2)}`).toEqual([]);
}

test.describe('375 px layout', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('public pages', async ({ page }) => {
    for (const path of ['/login', '/register', '/does-not-exist']) {
      await page.goto(path);
      await check(page, path);
    }
  });

  test('app pages and overlays', async ({ page, request }) => {
    test.setTimeout(180_000);
    await setTarget(request, 200);
    await registerUser(page);
    await check(page, '/dashboard (empty)');
    await page.goto('/monitors');
    await check(page, '/monitors (empty)');

    // Long names and URLs on purpose: they are what breaks narrow layouts.
    const created = await page.request.post('/api/monitors', {
      data: {
        name: 'Payments API with a fairly long monitor name',
        url: `${TARGET_HEALTH_URL}?with=a-rather-long-query-string-to-stress-the-layout`,
        intervalSeconds: 5,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const monitor = (await created.json()) as { id: string };
    for (const data of [
      { type: 'EMAIL', name: 'On-call', destination: 'oncall-team@example.com' },
      {
        type: 'WEBHOOK',
        name: 'Ops webhook',
        // https and a host that resolves (the API checks both); long on purpose. Nothing listens
        // there: the alert just records a failed delivery.
        destination: 'https://127.0.0.1:8443/services/T000B000/XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
      },
    ]) {
      const res = await page.request.post('/api/alerts/channels', { data });
      expect(res.status(), await res.text()).toBe(201);
    }

    await setTarget(request, 503);
    let incidentPath = '';
    await eventually(
      page,
      '/incidents',
      async () => {
        const row = tableRow(page, 'Payments API');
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
    for (const path of pages) {
      await page.goto(path);
      await check(page, path);
    }

    // Overlays.
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible();
    await check(page, 'navigation sheet');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^Open user menu/ }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await check(page, 'user menu');
    await page.keyboard.press('Escape');

    await page.goto(`/monitors/${monitor.id}`);
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('dialog', { name: /delete/i })).toBeVisible();
    await check(page, 'delete monitor dialog');
    await page.keyboard.press('Escape');

    await page.getByRole('switch', { name: 'Failures only' }).click();
    await tableRow(page, /503/).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await check(page, 'check details sheet');
    await page.keyboard.press('Escape');

    await page.goto('/alerts');
    await page
      .getByRole('button', { name: /add channel/i })
      .first()
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await check(page, 'add channel dialog');
  });
});
