import { test, expect } from './fixtures';
import { FAKE_BASE, FAKE_KEY, addProvider, expectH1, goView, openApp, SHOTS } from './helpers';

test.describe('providers', () => {
  test('first run: empty states lead straight to provider setup', async ({ page }) => {
    await openApp(page);
    await expectH1(page, 'Studio');

    // The setup gate sits at the top of Studio and links to the provider view.
    await expect(page.getByTestId('provider-gate')).toBeVisible();
    await page.getByTestId('gate-open-providers').click();
    await expectH1(page, 'Providers');
    await expect(page.getByTestId('provider-empty')).toBeVisible();

    await page.getByTestId('provider-add-empty').click();
    await expect(page.getByTestId('provider-dialog')).toBeVisible();
    await page.getByTestId('modal-close').click();
    await expect(page.getByTestId('provider-dialog')).toHaveCount(0);
    await expect(page.getByTestId('sidebar-provider')).toContainText('No provider connected');
  });

  test('add, test, fetch models, edit, toggle and delete a provider', async ({ page }) => {
    await openApp(page);
    await goView(page, 'providers');
    await expectH1(page, 'Providers');
    await page.getByTestId('provider-add').click();

    // Quick-fill presets set label + base URL, then we overwrite with the sandbox endpoint.
    await page.getByTestId('provider-preset-openai').click();
    await expect(page.getByTestId('provider-baseurl')).toHaveValue('https://api.openai.com/v1');
    await expect(page.getByTestId('provider-label')).toHaveValue('OpenAI');
    await page.getByTestId('provider-label').fill('Sandbox Lab');
    await page.getByTestId('provider-baseurl').fill(FAKE_BASE);
    await page.getByTestId('provider-apikey').fill(FAKE_KEY);

    // Extra header rows can be added and removed.
    await page.getByTestId('provider-header-add').click();
    await expect(page.getByTestId('provider-header-row')).toHaveCount(1);
    await page.getByTestId('provider-header-remove').click();
    await expect(page.getByTestId('provider-header-row')).toHaveCount(0);

    await page.getByTestId('provider-dialog-test').click();
    const dialogResult = page.locator('[data-testid="provider-dialog-test-result"][data-ok="true"]');
    await expect(dialogResult).toBeVisible();
    await expect(dialogResult).toContainText('8 models');
    await page.screenshot({ path: `${SHOTS}/desktop-provider-dialog.png` });

    await page.getByTestId('provider-save').click();
    await expect(page.getByTestId('provider-dialog')).toHaveCount(0);

    const card = page.locator('[data-testid="provider-card"][data-label="Sandbox Lab"]');
    await expect(card).toBeVisible();
    await expect(card.getByTestId('provider-baseurl')).toHaveText(FAKE_BASE);
    await expect(card.getByTestId('provider-model-count')).toHaveText('8');
    await expect(card.getByTestId('provider-models')).toContainText('sandbox-loose');

    // Key is masked by default and only revealed on request.
    await expect(card.getByTestId('provider-key')).toHaveText('••••••••-key');
    await card.getByTestId('provider-key-toggle').click();
    await expect(card.getByTestId('provider-key')).toHaveText(FAKE_KEY);
    await card.getByTestId('provider-key-toggle').click();
    await expect(card.getByTestId('provider-key')).toHaveText('••••••••-key');

    // Test connection from the card.
    await card.getByTestId('provider-test').click();
    const result = card.getByTestId('provider-test-result');
    await expect(result).toHaveAttribute('data-ok', 'true');
    await expect(result).toContainText('models available via proxy');
    await expect(card.getByTestId('provider-models')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/desktop-providers.png` });

    // Edit the label.
    await card.getByTestId('provider-edit').click();
    await page.getByTestId('provider-label').fill('Sandbox Lab 2');
    await page.getByTestId('provider-save').click();
    await expect(page.locator('[data-testid="provider-card"][data-label="Sandbox Lab 2"]')).toBeVisible();

    // Disable → the top bar reports no active provider; enable again.
    const card2 = page.locator('[data-testid="provider-card"][data-label="Sandbox Lab 2"]');
    await card2.getByTestId('provider-enabled').uncheck();
    await expect(card2).toContainText('Disabled');
    await expect(page.getByTestId('topbar-provider')).toContainText('No provider');
    await card2.getByTestId('provider-enabled').check();
    await expect(page.getByTestId('topbar-provider')).toContainText('Sandbox Lab 2');

    // Reload keeps the provider and its key in localStorage.
    await page.reload();
    await expectH1(page, 'Providers');
    await expect(page.locator('[data-testid="provider-card"][data-label="Sandbox Lab 2"]')).toBeVisible();
    await expect(page.getByTestId('provider-model-count').first()).toHaveText('8');

    // Delete removes the provider and the key from storage.
    await page.locator('[data-testid="provider-card"][data-label="Sandbox Lab 2"]').getByTestId('provider-delete').click();
    await expect(page.getByTestId('provider-empty')).toBeVisible();
    const storage = await page.evaluate(() => JSON.stringify(localStorage));
    expect(storage).not.toContain(FAKE_KEY);
  });

  test('invalid base URL is rejected before saving', async ({ page }) => {
    await openApp(page);
    await goView(page, 'providers');
    await page.getByTestId('provider-add').click();
    await page.getByTestId('provider-label').fill('Broken');
    await page.getByTestId('provider-baseurl').fill('not a url');
    await page.getByTestId('provider-save').click();
    await expect(page.getByTestId('provider-dialog')).toBeVisible();
    await expect(page.getByTestId('provider-dialog')).toContainText('must start with https:// or http://');
    await page.getByTestId('modal-close').click();
    await expect(page.getByTestId('provider-empty')).toBeVisible();
  });

  test('fake provider is reachable through /api/proxy', async ({ request }) => {
    const res = await request.post('/api/proxy', {
      data: {
        url: `${FAKE_BASE}/models`,
        method: 'GET',
        headers: { Authorization: `Bearer ${FAKE_KEY}` },
      },
    });
    expect(res.ok()).toBeTruthy();
    expect(res.headers()['x-promptsmith-proxy']).toBe('stream');
    const json = await res.json();
    expect(json.data.map((m: { id: string }) => m.id)).toContain('sandbox-loose');
  });

  test('addProvider helper works', async ({ page }) => {
    await openApp(page);
    await addProvider(page);
    await expect(page.getByTestId('provider-card')).toHaveCount(1);
  });
});
