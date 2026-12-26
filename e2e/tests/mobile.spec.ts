import { expect, test } from '@playwright/test';
import { registerUser } from './helpers';

test('on an iPhone 13 the menu opens and reaches the monitors page', async ({ page }) => {
  await registerUser(page);

  // The sidebar is hidden on small screens; the hamburger opens it in a sheet.
  const open = page.getByRole('button', { name: 'Open navigation' });
  await expect(open).toBeVisible();
  await open.click();

  const nav = page.getByRole('dialog', { name: 'Navigation' });
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Monitors' }).click();

  await page.waitForURL('**/monitors');
  await expect(page.getByRole('heading', { name: 'Monitors', level: 1 })).toBeVisible();
  await expect(nav).toBeHidden();
});
