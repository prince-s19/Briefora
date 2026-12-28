/// <reference lib="dom" />

import { expect, test } from '@playwright/test';

test.describe('request guard, touch targets, and PWA manifest', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    serviceWorkers: 'block',
  });

  test('keeps obvious small talk out of analysis and preserves the message for correction', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
    });
    await page.goto('/#/chat');

    const input = page.getByRole('textbox', { name: 'Message input' });
    await input.fill('ok thanks see you tomorrow bro');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    await expect(page.getByRole('alert')).toContainText(/doesn't look like a client request yet/i);
    await expect(input).toContainText('ok thanks see you tomorrow bro');
    await expect(page.getByText(/Checked 0 points/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open Brief' })).toHaveCount(0);
  });

  test('dismisses the request guard error without clearing the draft', async ({ page }) => {
    await page.addInitScript(() => {
      globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
    });
    await page.goto('/#/chat');

    const input = page.getByRole('textbox', { name: 'Message input' });
    await input.fill('ok thanks see you tomorrow bro');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    const requestError = page
      .getByRole('alert')
      .filter({ hasText: /doesn't look like a client request yet/i });
    await expect(requestError).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss request error' }).click();

    await expect(requestError).toHaveCount(0);
    await expect(input).toContainText('ok thanks see you tomorrow bro');
  });

  test('asks before saving a vague empty analysis and creates questions only after confirmation', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
    });
    await page.route('**/api/ai', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ task: 'review', output: { points: [] } }),
      }),
    );
    await page.goto('/#/chat');

    const input = page.getByRole('textbox', { name: 'Message input' });
    await input.fill('Can you help me with something?');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    await expect(page.getByText(/No actionable details were found/i)).toBeVisible();
    await expect(input).toContainText('Can you help me with something?');
    await expect(page.getByRole('button', { name: 'Open Brief' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Continue with clarification questions' }).click();
    await expect(page.getByRole('button', { name: 'Open Brief' })).toBeVisible();
    await expect(page.getByText('10 ranked questions ready', { exact: true })).toBeVisible();
  });

  test('keeps core-screen touch targets at least 44px and supports keyboard navigation', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
    });
    await page.goto('/');

    const getStarted = page.getByRole('button', { name: 'Get Started' }).first();
    await getStarted.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: /What did the client send\?/ })).toBeVisible();

    async function expectTouchTargets(width: number) {
      await page.setViewportSize({ width, height: 844 });
      const measurements = await page
        .locator(
          '#root button:visible, #root [role="button"]:visible, #root [role="tab"]:visible, #root [role="menuitem"]:visible',
        )
        .evaluateAll((elements) =>
          elements.map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              name: element.getAttribute('aria-label') ?? element.textContent.trim(),
              width: rect.width,
              height: rect.height,
            };
          }),
        );
      expect(
        measurements.filter(
          (target) => target.height < 43.99 || (target.name.length > 0 && target.width < 44),
        ),
      ).toEqual([]);
      expect(
        await page.locator('html').evaluate((root) => root.scrollWidth <= root.clientWidth),
      ).toBe(true);
    }

    await expectTouchTargets(390);
    await expectTouchTargets(820);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.getByRole('button', { name: /AI: On/ }).click();
    await page
      .getByRole('textbox', { name: 'Message input' })
      .fill('Need 5 pages for a bakery website with online ordering and a contact form.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByRole('button', { name: 'Open full Review' }).waitFor();
    await page.getByRole('button', { name: 'Open full Review' }).click();

    await expect(page.getByRole('heading', { name: /Review Extracted Points/ })).toBeVisible();
    await expectTouchTargets(390);
    await expectTouchTargets(820);
    await page.setViewportSize({ width: 390, height: 844 });

    const proceed = page.getByRole('button', { name: 'Proceed to brief' });
    if (await proceed.isDisabled()) {
      await page.getByRole('button', { name: 'Set Unclear' }).first().click();
    }
    await proceed.click();
    await expect(page.getByRole('heading', { name: /Project Brief/ })).toBeVisible();
    await expectTouchTargets(390);
    await expectTouchTargets(820);
  });

  test('serves exactly one canonical generated PWA manifest', async ({ page }) => {
    await page.goto('/');
    const manifestLinks = page.locator('link[rel="manifest"]');
    await expect(manifestLinks).toHaveCount(1);
    await expect(manifestLinks).toHaveAttribute('href', '/manifest.webmanifest');

    const response = await page.request.get('/manifest.webmanifest');
    expect(response.ok()).toBe(true);
    const manifest = (await response.json()) as {
      id?: string;
      name?: string;
      description?: string;
      theme_color?: string;
      shortcuts?: unknown[];
      icons?: Array<{ src: string; purpose?: string }>;
    };
    expect(manifest.name).toBe('Briefora');
    expect(manifest.id).toBe('/');
    expect(manifest.description).toBeTruthy();
    expect(manifest.theme_color).toBe('#ffffff');
    expect(manifest.shortcuts?.length).toBeGreaterThan(0);
    expect(manifest.icons?.some((icon) => icon.purpose === 'maskable')).toBe(true);
    for (const icon of manifest.icons ?? []) {
      expect((await page.request.get(icon.src)).ok()).toBe(true);
    }
  });
});
