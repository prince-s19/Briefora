import { expect, test } from '@playwright/test';

test('renders neutral Briefora placeholder without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Briefora' })).toBeVisible();
  expect(errors).toEqual([]);
});
