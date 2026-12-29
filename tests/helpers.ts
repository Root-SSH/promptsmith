import fs from 'node:fs';
import { expect, type Page } from '@playwright/test';

export const FAKE_BASE = 'http://127.0.0.1:4010/v1';
export const FAKE_KEY = 'sandbox-key';
export const SHOTS = 'tests/.artifacts';

fs.mkdirSync(SHOTS, { recursive: true });

export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
}

export async function expectH1(page: Page, name: string): Promise<void> {
  await expect(page.locator('h1')).toHaveText(name);
}

/** Navigate to a view through the sidebar (desktop) or bottom nav + More sheet (mobile). */
export async function goView(page: Page, view: string, mobile = false): Promise<void> {
  if (!mobile) {
    await page.getByTestId(`side-${view}`).click();
    return;
  }
  if (['studio', 'bench', 'chains', 'library'].includes(view)) {
    await page.getByTestId(`nav-${view}`).click();
    return;
  }
  await page.getByTestId('nav-more').click();
  await page.getByTestId(`more-${view}`).click();
}

/** Fill the provider dialog with the sandbox provider values. */
export async function fillProviderDialog(
  page: Page,
  opts: { label?: string; baseUrl?: string; apiKey?: string } = {},
): Promise<void> {
  await page.getByTestId('provider-label').fill(opts.label ?? 'Sandbox Lab');
  await page.getByTestId('provider-baseurl').fill(opts.baseUrl ?? FAKE_BASE);
  await page.getByTestId('provider-apikey').fill(opts.apiKey ?? FAKE_KEY);
}

/** Adds the sandbox provider through the UI and waits until its 8 models are cached. */
export async function addProvider(page: Page, opts: { mobile?: boolean } = {}): Promise<void> {
  await goView(page, 'providers', opts.mobile);
  await expectH1(page, 'Providers');
  await page.getByTestId('provider-add').click();
  await expect(page.getByTestId('provider-dialog')).toBeVisible();
  await fillProviderDialog(page);
  await page.getByTestId('provider-dialog-test').click();
  await expect(page.locator('[data-testid="provider-dialog-test-result"][data-ok="true"]')).toBeVisible();
  await page.getByTestId('provider-save').click();
  await expect(page.getByTestId('provider-dialog')).toHaveCount(0);
  await expect(page.locator('[data-testid="provider-model-count"]').first()).toHaveText('8');
}

/** Studio → New draft (handles the unsaved-changes confirmation when it appears). */
export async function startNewDraft(page: Page): Promise<void> {
  await page.getByTestId('studio-new').click();
  await page.waitForTimeout(200);
  const confirm = page.getByTestId('confirm-new-draft');
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(page.getByTestId('toast-host')).toBeVisible();
}

/** Creates and saves a prompt through the Studio UI, then leaves a clean draft. */
export async function createPrompt(page: Page, title: string, objective: string, mobile = false): Promise<void> {
  await goView(page, 'studio', mobile);
  await expectH1(page, 'Studio');
  await startNewDraft(page);
  await page.getByTestId('studio-title').fill(title);
  await page.getByTestId('studio-objective').fill(objective);
  await page.getByTestId('studio-save').click();
  await expect(page.getByTestId('studio-assembled-panel')).not.toContainText('not saved yet');
}

/** Make the target editor rows match `models` (adds rows, selects models, removes extras). */
export async function setTargetModels(page: Page, prefix: string, models: string[]): Promise<void> {
  for (let i = 0; i < models.length; i++) {
    if (i > 0 && (await page.getByTestId(`${prefix}-${i}-model`).count()) === 0) {
      await page.getByTestId(`${prefix}-add`).click();
    }
    const select = page.getByTestId(`${prefix}-${i}-model`);
    await select.waitFor();
    await select.selectOption(models[i]);
  }
  for (let i = models.length; i < 6; i++) {
    const remove = page.getByTestId(`${prefix}-${i}-remove`);
    if ((await remove.count()) === 0) break;
    await remove.first().click();
  }
}

/** Width of the document compared to the viewport; fails the test on horizontal overflow. */
export async function expectNoOverflow(page: Page, label: string): Promise<void> {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScroll: document.body.scrollWidth,
  }));
  expect(sizes.scrollWidth, `${label}: document scrollWidth ${sizes.scrollWidth} vs viewport ${sizes.innerWidth}`).toBeLessThanOrEqual(
    sizes.innerWidth,
  );
  expect(sizes.bodyScroll, `${label}: body scrollWidth ${sizes.bodyScroll} vs viewport ${sizes.innerWidth}`).toBeLessThanOrEqual(
    sizes.innerWidth,
  );
}
