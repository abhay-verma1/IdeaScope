import { expect, test } from '@playwright/test';

const token = process.env.E2E_SESSION_TOKEN;
const projectId = process.env.E2E_PROJECT_ID ?? '1';
const SHOTS = 'e2e/.artifacts/screenshots';

test.skip(!token, 'set E2E_SESSION_TOKEN to run signed-in tests');

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([
    { name: 'next-auth.session-token', value: token!, url: baseURL ?? 'http://localhost:3000' },
  ]);
});

test('header shows the profile link when signed in', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Profile' })).toBeVisible();
});

test('profile lists tracked projects', async ({ page }) => {
  await page.goto('/profile');
  await expect(page.getByText(/GitHub connected as/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/profile-light.png`, fullPage: true });
});

test('project page shows the completion report', async ({ page }) => {
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByText('Estimated completion', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Code structure' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: /What similar finished projects have/ }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Risk, time and cost' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Interview value' })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${SHOTS}/project-light.png`, fullPage: true });
});

test('mark an analysed idea without a repo; it appears on the profile', async ({ page }) => {
  const title = `E2E idea ${Date.now()}`;
  await page.goto('/analyze');
  await page.getByLabel('Idea title').fill(title);
  await page
    .getByLabel('Describe the idea')
    .fill('A habit tracker where friends keep daily streaks together and nudge each other.');
  await page.getByRole('button', { name: 'Analyze idea' }).click();
  await page.getByRole('button', { name: 'Mark as my project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Mark as your project' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Save project' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Saved to your projects' }),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/mark-toast-light.png` });
  await expect(page.getByRole('link', { name: /Marked · View project/ })).toBeVisible();

  await page.goto('/profile');
  const card = page.getByRole('link', { name: new RegExp(title) });
  await expect(card).toBeVisible();
  await expect(card.getByText('No repo yet')).toBeVisible();
  await card.click();
  await expect(page.getByRole('heading', { name: 'Connect your repo' })).toBeVisible();
});

test('delete account asks for confirmation and can be cancelled', async ({ page }) => {
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole('button', { name: 'Delete everything' });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/Type delete to confirm/).fill('delete');
  await expect(confirm).toBeEnabled();
  await dialog.getByRole('button', { name: 'Keep my account' }).click();
  await expect(dialog).toBeHidden();
});

test('another user’s project is a 404', async ({ page }) => {
  const res = await page.goto('/projects/999999');
  expect(res?.status()).toBe(404);
});
