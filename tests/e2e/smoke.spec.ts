import { expect, test } from '@playwright/test';
import LZString from 'lz-string';

test('completes create project -> paste request -> analyze -> review -> brief -> client link', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Briefora' })).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  await nav.getByRole('button', { name: 'Request' }).click();
  await expect(page.getByRole('heading', { name: 'Project Required' })).toBeVisible();
  await page.getByRole('button', { name: 'Go to Projects' }).click();

  await page.getByLabel('Project name').fill('Bakery Website');
  await page.getByLabel('Client label').fill('Meera');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByText(/Active project:\s*Bakery Website \(Meera\)/)).toBeVisible();

  await nav.getByRole('button', { name: 'Request' }).click();
  await expect(
    page.getByRole('heading', { name: /Client Request Input — Bakery Website/ }),
  ).toBeVisible();

  await page.getByLabel(/Use AI review when online/).uncheck();
  await page
    .getByLabel(/Paste client request/)
    .fill(
      'We need 5 pages: home, menu, gallery, about, contact. Budget is INR 15000 with 50% advance. Launch ASAP please.',
    );
  await page.getByRole('button', { name: 'Analyze request' }).click();

  await expect(
    page.getByRole('heading', { name: /Review Extracted Points — Bakery Website/ }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Original request text' })).toBeVisible();

  await page.getByRole('button', { name: 'Set Unclear' }).first().click();
  await page.getByRole('button', { name: 'Proceed to brief' }).click();

  await expect(page.getByRole('heading', { name: /Project Brief — Bakery Website/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Deliverables Checklist' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Ranked Client Questions/ })).toBeVisible();

  await page.getByRole('button', { name: 'Create client link' }).click();
  await expect(page.locator('#brief-generated-client-link')).toHaveValue(/#q=/);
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
  await expect(page.getByText(/Project:\s*Bakery Site/)).toBeVisible();
  await expect(page.getByLabel(/1\. What is the target launch date\?/)).toBeVisible();

  await page.getByLabel(/1\. What is the target launch date\?/).fill('Next Friday');
  await page.getByRole('button', { name: 'Build reply code' }).click();

  const replyCodeField = page.getByRole('textbox', { name: 'Reply code for the freelancer' });
  await expect(replyCodeField).toHaveValue(/^BR1:/);

  expect(serverRequests).toEqual([]);
  expect(errors).toEqual([]);
});
