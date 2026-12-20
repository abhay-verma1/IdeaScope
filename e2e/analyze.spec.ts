import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'e2e/.artifacts/screenshots';

async function analyzeIdea(page: Page) {
  await page.goto('/analyze');
  await page.getByLabel('Idea title').fill('Chat with your PDFs');
  await page
    .getByLabel('Describe the idea')
    .fill(
      'A retrieval augmented generation chatbot: upload PDF documents, they are chunked and ' +
        'embedded into a vector database, and an LLM answers questions about them with ' +
        'citations to the exact source pages, so students can study from their lecture notes.',
    );
  await page.getByLabel('Planned features').fill('PDF upload\nsemantic search\ncitations');
  await page.getByLabel('Tech stack').fill('python, langchain, streamlit');
  await page.getByRole('button', { name: 'Analyze idea' }).click();
}

test('analyze an idea: score with evidence, then the trend graph', async ({ page }) => {
  await analyzeIdea(page);

  const tabs = page.getByRole('tablist', { name: 'Report sections' });
  await expect(tabs.getByRole('tab')).toHaveText([
    'Similarity',
    'Graphs',
    'Interview value',
    'Risk & cost',
  ]);
  await expect(tabs.getByRole('tab', { name: 'Similarity' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await expect(page.getByText('Uniqueness score').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: /Closest existing projects/ })).toBeVisible();
  await expect(page.locator('ol li a[href^="https://github.com/"]').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/similarity-light.png`, fullPage: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${SHOTS}/similarity-top-light.png` });

  await tabs.getByRole('tab', { name: 'Similarity' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Graphs' })).toHaveAttribute('aria-selected', 'true');

  await expect(page.locator('.recharts-surface').first()).toBeVisible();
  await expect(page.getByText('Show as table')).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${SHOTS}/graphs-light.png`, fullPage: true });

  await page.getByRole('button', { name: 'Edit idea' }).click();
  await expect(page.getByLabel('Idea title')).toHaveValue('Chat with your PDFs');
});

test('risk & cost: detected chips, five risks, time and two cost scenarios', async ({ page }) => {
  await analyzeIdea(page);
  await page.getByRole('tab', { name: 'Risk & cost' }).click();

  await expect(page.getByRole('button', { name: 'Remove LLM calls' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove File uploads' })).toBeVisible();

  const risks = page.locator('section[aria-labelledby="risk-heading"] article');
  await expect(risks).toHaveCount(5);
  await expect(page.getByText('Textbook baseline: basic COCOMO (1981)')).toBeVisible();
  const costs = page.locator('section[aria-labelledby="cost-heading"] article');
  await expect(costs).toHaveCount(2);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${SHOTS}/risk-light.png`, fullPage: true });

  await page.getByLabel('Add to capabilities').selectOption({ label: 'Payments' });
  await page.getByRole('button', { name: 'Re-estimate' }).click();
  await expect(page.getByRole('button', { name: 'Remove Payments' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Re-estimate' })).toBeDisabled();
});

test('interview value: score, four sub-scores and questions with notes', async ({ page }) => {
  await analyzeIdea(page);
  await page.getByRole('tab', { name: 'Interview value' }).click();
  await expect(page.getByText('Interview value (potential)')).toBeVisible();
  await expect(page.getByRole('meter')).toHaveCount(4);
  const questions = page.locator('ol > li details');
  await expect(questions.first()).toBeVisible();
  await questions.first().locator('summary').click();
  await expect(page.getByText('A good answer covers').first()).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${SHOTS}/interview-light.png`, fullPage: true });
});

test('dark mode renders the report', async ({ browser }) => {
  const page = await browser.newPage({ colorScheme: 'dark' });
  await analyzeIdea(page);
  await expect(page.getByText('Uniqueness score').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/similarity-dark.png`, fullPage: true });
  await page.getByRole('tab', { name: 'Graphs' }).click();
  await expect(page.locator('.recharts-surface').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/graphs-dark.png`, fullPage: true });
  await page.getByRole('tab', { name: 'Risk & cost' }).click();
  await expect(page.locator('section[aria-labelledby="risk-heading"] article')).toHaveCount(5);
  await page.screenshot({ path: `${SHOTS}/risk-dark.png`, fullPage: true });
  await page.getByRole('tab', { name: 'Interview value' }).click();
  await expect(page.getByRole('meter')).toHaveCount(4);
  await page.screenshot({ path: `${SHOTS}/interview-dark.png`, fullPage: true });
  await page.close();
});

test('signed out, "Mark as my project" opens a sign-in modal that Esc closes', async ({ page }) => {
  await analyzeIdea(page);
  await page.getByRole('button', { name: 'Mark as my project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in to save projects' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Sign in with GitHub' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/mark-modal-light.png` });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('home: example carousel opens the analyzer pre-filled', async ({ page }) => {
  await page.goto('/');
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${SHOTS}/home-light.png`, fullPage: true });
  const carousel = page.getByRole('region', { name: 'Example ideas' });
  await expect(carousel.getByRole('group')).toHaveCount(6);
  await carousel.getByRole('button', { name: 'Next' }).click();
  await carousel.getByRole('link', { name: /URL shortener/ }).click();
  await expect(page.getByLabel('Idea title')).toHaveValue('URL shortener');
});

test('home renders in dark mode', async ({ browser }) => {
  const page = await browser.newPage({ colorScheme: 'dark' });
  await page.goto('/');
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${SHOTS}/home-dark.png`, fullPage: true });
  await page.close();
});

test('privacy page is linked from the footer', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Footer' })
    .getByRole('link', { name: 'Privacy' })
    .click();
  await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Deleting your data' })).toBeVisible();
});

test('validation errors show next to the fields', async ({ page }) => {
  await page.goto('/analyze');
  await page.screenshot({ path: `${SHOTS}/form-light.png`, fullPage: true });
  await page.getByLabel('Idea title').fill('x');
  await page.getByRole('button', { name: 'Analyze idea' }).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(page.getByRole('tablist')).toHaveCount(0);
});
