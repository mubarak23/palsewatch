import { expect, test } from '@playwright/test';
import { TARGET_HEALTH_URL } from '../stack';
import { eventually, registerUser, setTarget, tableRow } from './helpers';

const MONITOR = 'E2E target';
const CHANNEL = 'E2E on-call email';
/** Spec §13.3: DOWN and the incident within 30 s of the target failing. */
const WITHIN = 30_000;

test('a monitor goes down, opens an incident, sends an alert and recovers', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await setTarget(request, 200);

  await test.step('register a user', async () => {
    await registerUser(page);
  });

  await test.step('add an email alert channel', async () => {
    await page.goto('/alerts');
    await page.getByRole('button', { name: 'Add channel' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add alert channel' });
    await dialog.getByLabel('Name').fill(CHANNEL);
    await dialog.getByLabel('Email address').fill('oncall@example.com');
    await dialog.getByRole('button', { name: 'Add channel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: CHANNEL })).toBeVisible();
  });

  const monitorUrl = await test.step('create a monitor for the target', async () => {
    await page.goto('/monitors/new');
    await page.getByLabel('Name').fill(MONITOR);
    await page.getByLabel('URL').fill(TARGET_HEALTH_URL);
    await page.getByRole('button', { name: 'Create monitor' }).click();
    await page.waitForURL(/\/monitors\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    const url = new URL(page.url()).pathname;

    // The form only offers 30 s and up. E2E_MIN_INTERVAL lets the API accept 5 s, so switch
    // to it with the same session (page.request shares the browser's cookies).
    const id = url.split('/').pop();
    const res = await page.request.patch(`/api/monitors/${id}`, { data: { intervalSeconds: 5 } });
    expect(res.status(), await res.text()).toBe(200);
    return url;
  });

  await test.step('the monitor is UP on the dashboard and the monitors list', async () => {
    const row = () => tableRow(page, MONITOR);
    await eventually(
      page,
      '/dashboard',
      () => expect(row().getByText('Up', { exact: true })).toBeVisible({ timeout: 2_000 }),
      WITHIN,
    );
    await page.goto('/monitors');
    await expect(row().getByText('Up', { exact: true })).toBeVisible();
  });

  const incidentUrl =
    await test.step('target returns 503: DOWN and an open incident within 30 s', async () => {
      await setTarget(request, 503);
      const started = Date.now();

      await eventually(
        page,
        '/monitors',
        () =>
          expect(tableRow(page, MONITOR).getByText('Down', { exact: true })).toBeVisible({
            timeout: 2_000,
          }),
        WITHIN,
      );
      await page.goto(monitorUrl);
      await page.getByRole('link', { name: 'View the open incident' }).click();
      await page.waitForURL(/\/incidents\/[0-9a-f-]{36}$/, { timeout: 15_000 });
      const url = new URL(page.url()).pathname;
      await expect(page.getByText('Open', { exact: true }).first()).toBeVisible();
      expect(Date.now() - started).toBeLessThan(WITHIN);

      await page.goto('/incidents');
      await expect(tableRow(page, MONITOR).getByText('Open', { exact: true })).toBeVisible();
      return url;
    });

  await test.step('an alert delivery is recorded', async () => {
    await eventually(
      page,
      '/alerts',
      async () => {
        await page.getByRole('button', { name: 'History' }).click();
        const sheet = page.getByRole('dialog', { name: 'Delivery history' });
        const row = tableRow(sheet, 'Monitor down');
        await expect(row.getByText('Sent', { exact: true })).toBeVisible({ timeout: 2_000 });
      },
      WITHIN,
    );
  });

  await test.step('target returns 200: the incident resolves and the timeline shows it', async () => {
    await setTarget(request, 200);
    await eventually(
      page,
      incidentUrl,
      async () => {
        await expect(page.getByText('Resolved', { exact: true }).first()).toBeVisible({
          timeout: 2_000,
        });
        await expect(
          page.getByTestId('timeline-label').filter({ hasText: 'Incident resolved' }),
        ).toBeVisible();
      },
      WITHIN,
    );
    await expect(
      page.getByTestId('timeline-label').filter({ hasText: 'Incident opened' }),
    ).toBeVisible();
  });
});
