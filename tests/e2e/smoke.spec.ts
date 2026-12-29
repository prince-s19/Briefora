import { expect, test } from '@playwright/test';
import LZString from 'lz-string';

test('starts on landing page -> Get Started -> Chat -> analyze -> review -> brief -> client link', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.addInitScript(() => {
    globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
  });
  await page.goto('/');
  await expect(page.getByText('Briefora').first()).toBeVisible();
  await expect(page.getByText('Quote-or-Drop Guard').first()).toBeVisible();
  await expect(page.getByText('Confirmed', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Unclear', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Missing', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Get Started' }).first().click();

  await expect(page.getByRole('heading', { name: /What did the client send\?/ })).toBeVisible();

  // Dismiss one-time onboarding Product Tour if it auto-opens for a fresh browser profile.
  const skipTour = page.getByRole('button', { name: 'Skip' });
  const tourShown = await skipTour
    .waitFor({ state: 'visible', timeout: 2500 })
    .then(() => true)
    .catch(() => false);
  if (tourShown) {
    await skipTour.click();
  }

  await page.getByRole('button', { name: /AI: On \(masked\)/ }).click();
  const messageInput = page.getByRole('textbox', { name: 'Message input' }).first();
  await messageInput.click();
  await messageInput.fill(
    'We need 5 pages: home, menu, gallery, about, contact. Budget is INR 15000 with 50% advance. Launch ASAP please.',
  );
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Open full Review' })).toBeVisible();
  await page.getByRole('button', { name: 'Open full Review' }).click();

  await expect(page.getByRole('heading', { name: /Review Extracted Points/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Original request text' })).toBeVisible();

  await page.getByRole('button', { name: 'Set Unclear' }).first().click();
  await page.getByRole('button', { name: 'Proceed to brief' }).click();

  await expect(page.getByRole('heading', { name: /Project Brief/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Deliverables Checklist' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Ranked Client Questions/ })).toBeVisible();

  await page.getByRole('button', { name: 'Generate link', exact: true }).click();
  await expect(page.locator('input[value*="#q="]').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Form in New Tab' })).toHaveAttribute(
    'target',
    '_blank',
  );
  await expect(page.getByRole('button', { name: 'Download QR Poster (PNG)' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('restores the project brief after browser back from a client answer link', async ({
  page,
}) => {
  await page.addInitScript(() => {
    globalThis.localStorage.setItem('briefora_product_tour_seen_v1', '1');
  });
  await page.goto('/#/projects');
  await page.getByRole('button', { name: 'New Project' }).first().click();
  await page.getByRole('textbox', { name: 'Project Name' }).fill('History Test Project');
  await page.getByRole('button', { name: 'Create Project' }).click();
  await expect(page.getByRole('heading', { name: 'History Test Project' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.location.hash)).toMatch(/^#\/p\/[^/]+$/);

  const projectId = await page.evaluate(() => {
    const match = window.location.hash.match(/^#\/p\/([^/]+)/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  });
  expect(projectId).not.toBeNull();

  await page.goto(`/#/p/${encodeURIComponent(projectId ?? '')}/chat`);
  await page.getByRole('button', { name: 'AI: On (masked)' }).click();
  await page.getByRole('button', { name: 'Try sample' }).first().click();
  await expect(page.getByRole('button', { name: 'Open full Review' })).toBeVisible();
  await page.getByRole('button', { name: 'Open full Review' }).click();
  await page.getByRole('button', { name: 'Set Unclear' }).first().click();
  await page
    .getByRole('region', { name: /Review Extracted Points/ })
    .getByRole('button', { name: /Continue to Brief/i })
    .click();
  await expect(page.getByRole('heading', { name: /Project Brief/ })).toBeVisible();

  await page.getByRole('button', { name: 'Generate link', exact: true }).click();
  const linkInput = page.locator('input[value*="#q="]').first();
  await expect(linkInput).toBeVisible();
  await page.goto(await linkInput.inputValue());
  await expect(page.getByRole('heading', { name: 'History Test Project' })).toBeVisible();

  await page.goBack();
  await expect(page.getByRole('heading', { name: /Project Brief/ })).toBeVisible();
  await expect(page.getByText(/invalid or corrupted data/i)).toHaveCount(0);
});

test('opens #q= client link directly without creating a project or making server calls', async ({
  page,
}) => {
  const errors: string[] = [];
  const serverRequests: string[] = [];

  page.on('pageerror', (err) => errors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.includes('/api/') || req.method() !== 'GET') {
      serverRequests.push(`${req.method()} ${url}`);
    }
  });

  const payload = {
    v: 1,
    formId: 'form-e2e-1',
    revision: 1,
    projectId: 'proj-e2e-link',
    projectTitle: 'Bakery Site',
    clientName: 'Meera Nair',
    freelancerName: 'Prince S',
    questions: [
      {
        id: 'q-1',
        text: 'What is the target launch date?',
        slot: 'deadline',
        doubtPhrase: 'launch ASAP please',
        doubtReason: 'Relative timeline wording',
      },
    ],
  };
  const fragment = `#q=${LZString.compressToEncodedURIComponent(JSON.stringify(payload))}`;

  await page.goto(`/${fragment}`);

  await expect(page.getByRole('heading', { name: 'Bakery Site' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'What is the target launch date?' }),
  ).toBeVisible();
  await expect(page.getByText(/Why we're asking/)).toBeVisible();
  await expect(page.getByText(/launch ASAP please/)).toBeVisible();

  await page.locator('textarea').first().fill('Next Friday');
  await page.getByRole('button', { name: /Review & Submit/i }).click();
  await page.getByRole('button', { name: 'Submit Response' }).click();

  await expect(page.getByRole('heading', { name: 'Response Submitted' })).toBeVisible();
  await expect(page.locator('textarea, input').filter({ hasText: /^BR1:/ }).first()).toBeVisible();

  // Re-opening the same submitted link shows the one-time lock card.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your response has been shared' })).toBeVisible();

  expect(serverRequests).toEqual([]);
  expect(errors).toEqual([]);
});
