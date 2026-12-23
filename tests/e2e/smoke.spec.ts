import { expect, test } from '@playwright/test';
import LZString from 'lz-string';

test('starts on landing page -> Get Started -> Chat -> analyze -> review -> brief -> client link', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await expect(page.getByText('Briefora').first()).toBeVisible();
  await expect(page.getByText(/Quote-or-Drop/).first()).toBeVisible();
  await expect(page.getByText('Confirmed', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Unclear', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Missing', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Get Started' }).first().click();

  await expect(page.getByRole('heading', { name: /What did the client send\?/ })).toBeVisible();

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

  await page.getByRole('button', { name: 'Create client link' }).click();
  await expect(page.locator('input[value*="#q="]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Open client link' }).click();

  await expect(page.getByRole('heading', { name: 'Client Answer Link' })).toBeVisible();
  expect(errors).toEqual([]);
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
    projectId: 'proj-e2e-link',
    projectTitle: 'Bakery Site',
    questions: [{ id: 'q-1', text: 'What is the target launch date?', slot: 'deadline' }],
  };
  const fragment = `#q=${LZString.compressToEncodedURIComponent(JSON.stringify(payload))}`;

  await page.goto(`/${fragment}`);

  await expect(page.getByRole('heading', { name: 'Client Answer Link' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bakery Site' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'What is the target launch date?' }),
  ).toBeVisible();

  await page.getByLabel('Your answer').fill('Next Friday');
  await page.getByRole('button', { name: 'Review answers' }).click();
  await page.getByRole('button', { name: 'Build reply code' }).click();

  const replyCodeField = page.getByRole('textbox', { name: 'Reply code for the freelancer' });
  await expect(replyCodeField).toHaveValue(/^BR1:/);

  expect(serverRequests).toEqual([]);
  expect(errors).toEqual([]);
});
