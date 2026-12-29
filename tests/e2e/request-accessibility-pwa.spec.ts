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

    await input.fill('Hey, how are you doing today?');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    await expect(page.getByRole('alert')).toContainText(/doesn't look like a client request yet/i);
    await expect(input).toContainText('Hey, how are you doing today?');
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
    await expect(page.getByText('Can you help me with something?', { exact: true })).toHaveCount(1);
  });

  test('keeps core-screen touch targets at least 44px across layouts and supports keyboard navigation', async ({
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

    await expectTouchTargets(360);
    await expectTouchTargets(390);
    await expectTouchTargets(820);
    await expectTouchTargets(1280);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.getByRole('button', { name: /AI: On/ }).click();
    await page
      .getByRole('textbox', { name: 'Message input' })
      .fill('Need 5 pages for a bakery website with online ordering and a contact form.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByRole('button', { name: 'Open full Review' }).waitFor();
    await page.getByRole('button', { name: 'Open full Review' }).click();

    await expect(page.getByRole('heading', { name: /Review Extracted Points/ })).toBeVisible();
    await expectTouchTargets(360);
    await expectTouchTargets(390);
    await expectTouchTargets(820);
    await expectTouchTargets(1280);
    await page.setViewportSize({ width: 390, height: 844 });

    const proceed = page.getByRole('button', { name: 'Proceed to brief' });
    if (await proceed.isDisabled()) {
      await page.getByRole('button', { name: 'Set Unclear' }).first().click();
    }
    await proceed.click();
    await expect(page.getByRole('heading', { name: /Project Brief/ })).toBeVisible();
    await expectTouchTargets(360);
    await expectTouchTargets(390);
    await expectTouchTargets(820);
    await expectTouchTargets(1280);
  });

  test('keeps sent-message editing controls inside the chat bubble at every layout width', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
    });
    await page.goto('/#/chat');
    await page.getByRole('button', { name: /AI: On/ }).click();

    await page
      .getByRole('textbox', { name: 'Message input' })
      .fill('Need 5 pages: home, menu, gallery, about, and contact. Budget INR 15000.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByRole('button', { name: 'Edit prompt' }).waitFor();

    for (const width of [360, 390, 820, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const actionTargets = await page
        .locator('.pedit-inline__actions .pedit-inline__icon')
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const rect = button.getBoundingClientRect();
            return { width: rect.width, height: rect.height };
          }),
        );
      expect(
        actionTargets.filter((target) => target.width < 44 || target.height < 44),
        `sent prompt action targets at ${String(width)}px`,
      ).toEqual([]);
    }

    await page.getByRole('button', { name: 'Edit prompt' }).click();
    await expect(page.getByRole('textbox', { name: 'Edit sent prompt' })).toBeVisible();
    await page.waitForTimeout(500);

    for (const width of [360, 390, 820, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const layout = await page.locator('.pedit-inline__editor').evaluate((editor) => {
        const editorRect = editor.getBoundingClientRect();
        const parentRect = editor.parentElement?.getBoundingClientRect();
        const buttons = Array.from(
          editor.querySelectorAll<HTMLButtonElement>('.pedit-inline__footer button'),
        ).map((button) => {
          const rect = button.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          };
        });
        const buttonsDoNotOverlap = buttons.every((button, index) =>
          buttons.slice(index + 1).every((other) => {
            return (
              button.right <= other.left ||
              other.right <= button.left ||
              button.bottom <= other.top ||
              other.bottom <= button.top
            );
          }),
        );

        return {
          editorFitsParent:
            parentRect !== undefined &&
            editorRect.left >= parentRect.left - 0.5 &&
            editorRect.right <= parentRect.right + 0.5,
          buttonsDoNotOverlap,
          footerTargetsMeetMinimum: buttons.every(
            (button) => button.width >= 44 && button.height >= 44,
          ),
          footerTargetSizes: buttons.map((button) => ({
            width: button.width,
            height: button.height,
          })),
          pageHasNoHorizontalOverflow:
            document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        };
      });

      expect(layout.editorFitsParent, `editor fits at ${String(width)}px`).toBe(true);
      expect(layout.buttonsDoNotOverlap, `buttons do not overlap at ${String(width)}px`).toBe(true);
      expect(
        layout.footerTargetsMeetMinimum,
        `footer targets at ${String(width)}px: ${JSON.stringify(layout.footerTargetSizes)}`,
      ).toBe(true);
      expect(layout.pageHasNoHorizontalOverflow, `no overflow at ${String(width)}px`).toBe(true);
    }
  });

  test('keeps every workspace screen free of horizontal overflow on phone, tablet, and desktop', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
    });

    for (const screen of [
      'chat',
      'projects',
      'history',
      'review',
      'brief',
      'changes',
      'client',
      'share',
      'settings',
    ]) {
      await page.goto(`/#/${screen}`);
      await expect(page.locator('#root')).toBeVisible();

      for (const width of [360, 820, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const dimensions = await page.evaluate(() => ({
          viewport: document.documentElement.clientWidth,
          document: document.documentElement.scrollWidth,
          body: document.body.scrollWidth,
        }));
        expect(
          dimensions.document <= dimensions.viewport && dimensions.body <= dimensions.viewport,
          `${screen} at ${String(width)}px: ${JSON.stringify(dimensions)}`,
        ).toBe(true);
      }
    }
  });

  test('shows the approved five-item primary navigation on phones', async ({ page }) => {
    await page.addInitScript(() => {
      globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
    });
    await page.goto('/#/chat');
    await page.setViewportSize({ width: 360, height: 844 });

    const bottomNav = page.getByRole('navigation', { name: 'Primary navigation' });
    await expect(bottomNav).toBeVisible();
    for (const label of ['Projects', 'Request', 'Brief', 'Changes', 'Settings']) {
      await expect(bottomNav.getByRole('button', { name: label })).toBeVisible();
    }

    const navLayout = await bottomNav.evaluate((nav) => {
      const rect = nav.getBoundingClientRect();
      const pill = nav.querySelector<HTMLElement>('.briefora-phone-nav-pill');
      const pillRect = pill?.getBoundingClientRect();
      const slots = Array.from(nav.querySelectorAll<HTMLElement>('.briefora-phone-nav-slot'));
      const buttons = Array.from(nav.querySelectorAll('button')).map((button) => {
        const buttonRect = button.getBoundingClientRect();
        return { width: buttonRect.width, height: buttonRect.height };
      });
      return {
        insideViewport:
          rect.left >= -0.5 && rect.right <= document.documentElement.clientWidth + 0.5,
        pillIsRounded:
          pillRect !== undefined &&
          pill !== null &&
          pillRect.height >= 58 &&
          pillRect.width > pillRect.height &&
          getComputedStyle(pill).borderRadius !== '0px',
        everyItemHasNestedPill:
          slots.length === 5 &&
          slots.every((slot) => {
            const slotRect = slot.getBoundingClientRect();
            const button = slot.querySelector('button');
            const buttonRect = button?.getBoundingClientRect();
            return (
              slotRect.height >= 44 &&
              slotRect.width >= 44 &&
              buttonRect !== undefined &&
              buttonRect.width >= 44 &&
              buttonRect.height >= 44 &&
              buttonRect.left >= slotRect.left &&
              buttonRect.right <= slotRect.right
            );
          }),
        targetsMeetMinimum: buttons.every((button) => button.width >= 44 && button.height >= 44),
        noHorizontalOverflow:
          document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      };
    });
    expect(navLayout).toEqual({
      insideViewport: true,
      pillIsRounded: true,
      everyItemHasNestedPill: true,
      targetsMeetMinimum: true,
      noHorizontalOverflow: true,
    });
  });

  test('keeps the full mobile workspace logo and renders a compact scroll-to-bottom control', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
    });
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto('/#/chat');

    const headerLogo = page
      .getByRole('navigation', { name: 'Workspace header' })
      .getByRole('button', { name: 'Go to Briefora landing page' })
      .locator('img:visible');
    await expect(headerLogo).toBeVisible();
    expect((await headerLogo.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(24);

    await page
      .getByRole('textbox', { name: 'Message input' })
      .fill('Need a simple landing page for our bakery. Deadline ASAP. Budget INR 12000.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    await expect(page.getByRole('button', { name: 'Edit prompt' })).toBeVisible();
    await page.mouse.move(180, 400);
    await page.mouse.wheel(0, -700);

    const scrollControl = page.getByRole('button', { name: 'Scroll to bottom' });
    await expect(scrollControl).toBeVisible();
    const controlBox = await scrollControl.boundingBox();
    expect(controlBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(controlBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expect(scrollControl).toHaveCount(1);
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
