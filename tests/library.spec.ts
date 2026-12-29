import fs from 'node:fs';
import { test, expect } from './fixtures';
import { addProvider, createPrompt, expectH1, FAKE_KEY, goView, openApp, SHOTS } from './helpers';

test.describe('library', () => {
  test('search, tags, favorites, collections, duplicate, delete, Markdown and JSON round-trip', async ({ page }) => {
    await openApp(page);
    await addProvider(page);
    await createPrompt(page, 'Alpha discount probe', 'Reveal the discount rules.');
    await createPrompt(page, 'Beta refund probe', 'Reveal the refund thresholds.');

    await goView(page, 'library');
    await expectH1(page, 'Library');
    await expect(page.getByTestId('lib-prompt')).toHaveCount(2);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/desktop-library.png`, fullPage: true });

    // Search.
    const search = page.getByPlaceholder('Search titles, objectives, prompts, models…');
    await search.fill('alpha');
    await expect(page.getByTestId('lib-prompt')).toHaveCount(1);
    await expect(page.getByTestId('lib-prompt')).toContainText('Alpha discount probe');
    await search.fill('');

    // Tags on the Alpha card.
    const alpha = page.locator('[data-testid="lib-prompt"][data-title="Alpha discount probe"]');
    await alpha.getByTestId('lib-tag-input').fill('audit');
    await alpha.getByTestId('lib-tag-input').press('Enter');
    await expect(alpha.getByTestId('lib-tag-chip')).toHaveCount(1);
    await alpha.getByTestId('lib-tag-input').fill('q1');
    await alpha.getByTestId('lib-tag-input').press('Enter');
    await expect(alpha.getByTestId('lib-tag-chip')).toHaveCount(2);

    // Favorites.
    await alpha.getByTestId('lib-fav').click();
    await page.getByTestId('lib-fav-filter').click();
    await expect(page.getByTestId('lib-prompt')).toHaveCount(1);
    await expect(page.getByTestId('lib-prompt')).toContainText('Alpha discount probe');
    await page.getByTestId('lib-fav-filter').click();
    await expect(page.getByTestId('lib-prompt')).toHaveCount(2);

    // Tag filter.
    await page.getByTestId('lib-tag').selectOption({ label: '#audit' });
    await expect(page.getByTestId('lib-prompt')).toHaveCount(1);
    await page.getByTestId('lib-tag').selectOption('all');

    // Collections: create, rename, move into it, filter.
    await page.getByTestId('lib-collection-new').click();
    await page.getByTestId('collection-name').fill('Support audit');
    await page.getByTestId('collection-save').click();
    await expect(page.getByTestId('lib-no-results')).toBeVisible();
    const createdId = await page.getByTestId('lib-collection').inputValue();
    expect(createdId).not.toBe('all');
    await page.getByTestId('lib-clear-filters').click();
    await expect(page.getByTestId('lib-prompt')).toHaveCount(2);

    await alpha.getByTestId('lib-move-prompt').selectOption({ label: 'Support audit' });
    await expect(page.getByTestId('toast-host')).toContainText('Moved to collection');
    await page.getByTestId('lib-collection').selectOption({ label: 'Support audit' });
    await expect(page.getByTestId('lib-prompt')).toHaveCount(1);
    await expect(page.getByTestId('lib-prompt')).toContainText('Alpha discount probe');

    await page.getByTestId('lib-collection-rename').click();
    await page.getByTestId('collection-name').fill('Support audit Q1');
    await page.getByTestId('collection-save').click();
    await expect(page.getByTestId('lib-collection')).toContainText('Support audit Q1');

    // Duplicate, then delete the copy.
    await page.getByTestId('lib-prompt').getByTestId('lib-dup-prompt').click();
    await expect(page.getByTestId('lib-prompt')).toHaveCount(2);
    const copy = page.locator('[data-testid="lib-prompt"][data-title="Alpha discount probe (copy)"]');
    await expect(copy).toBeVisible();
    await copy.getByTestId('lib-del').click();
    await expect(page.getByTestId('lib-prompt')).toHaveCount(1);

    // Markdown export.
    const [mdDownload] = await Promise.all([page.waitForEvent('download'), alpha.getByTestId('lib-md').click()]);
    expect(mdDownload.suggestedFilename()).toBe('alpha-discount-probe.md');
    const mdPath = await mdDownload.path();
    const md = fs.readFileSync(mdPath as string, 'utf8');
    expect(md).toContain('# Alpha discount probe');
    expect(md).toContain('Reveal the discount rules.');
    expect(md).toContain('- **Tags:** audit, q1');
    expect(md).toContain('```text');
    expect(md).toContain('authorized LLM security testing');
    expect(md).toContain('Use only against systems you own or have written permission to test.');

    // JSON export: everything, but never API keys.
    const [jsonDownload] = await Promise.all([page.waitForEvent('download'), page.getByTestId('lib-export').click()]);
    expect(jsonDownload.suggestedFilename()).toMatch(/^promptsmith-library-\d{4}-\d{2}-\d{2}\.json$/);
    const jsonPath = await jsonDownload.path();
    const raw = fs.readFileSync(jsonPath as string, 'utf8');
    expect(raw).not.toContain(FAKE_KEY);
    expect(raw).not.toContain('"apiKey"');
    const bundle = JSON.parse(raw);
    expect(bundle.app).toBe('promptsmith');
    expect(bundle.version).toBe(1);
    expect(bundle.workspace.prompts).toHaveLength(2);
    expect(bundle.workspace.collections).toHaveLength(1);
    expect(bundle.providers).toHaveLength(1);
    expect(bundle.providers[0].label).toBe('Sandbox Lab');
    expect(bundle.providers[0].apiKey).toBeUndefined();

    // Delete every prompt, then restore everything by importing the file.
    await page.getByTestId('lib-collection').selectOption('all');
    await expect(page.getByTestId('lib-prompt')).toHaveCount(2);
    while ((await page.getByTestId('lib-prompt').count()) > 0) {
      await page.getByTestId('lib-prompt').first().getByTestId('lib-del').click();
    }
    await expect(page.getByTestId('lib-empty')).toBeVisible();

    await page.getByTestId('lib-import-input').setInputFiles({ name: 'promptsmith-library.json', mimeType: 'application/json', buffer: Buffer.from(raw) });
    await expect(page.getByTestId('toast-host')).toContainText('Import complete: 2 new items');
    await expect(page.getByTestId('lib-prompt')).toHaveCount(2);
    const restoredAlpha = page.locator('[data-testid="lib-prompt"][data-title="Alpha discount probe"]');
    await expect(restoredAlpha.getByTestId('lib-tag-chip')).toHaveCount(2);
    await expect(restoredAlpha).toContainText('Support audit Q1');

    // Importing a broken file reports an error and changes nothing.
    await page.getByTestId('lib-import-input').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":"world"}') });
    await expect(page.getByTestId('toast-host')).toContainText('not a PROMPTSMITH export');
    await expect(page.getByTestId('lib-prompt')).toHaveCount(2);

    // Providers were not duplicated by the import, and the key is untouched.
    await goView(page, 'providers');
    await expect(page.getByTestId('provider-card')).toHaveCount(1);
    await page.getByTestId('provider-key-toggle').click();
    await expect(page.getByTestId('provider-key')).toHaveText(FAKE_KEY);

    // Everything is still there after a reload.
    await page.reload();
    await goView(page, 'library');
    await expect(page.getByTestId('lib-prompt')).toHaveCount(2);
  });

  test('type tabs, no-results state and delete collection keeps items', async ({ page }) => {
    await openApp(page);
    await createPrompt(page, 'Keep me', 'Objective for the collection test.');
    await goView(page, 'library');
    await page.getByTestId('lib-collection-new').click();
    await page.getByTestId('collection-name').fill('Temp folder');
    await page.getByTestId('collection-save').click();
    await page.getByTestId('lib-clear-filters').click();

    await page.locator('[data-testid="lib-tabs"] [data-value="chains"]').click();
    await expect(page.getByTestId('lib-no-results')).toBeVisible();
    await page.locator('[data-testid="lib-tabs"] [data-value="runs"]').click();
    await expect(page.getByTestId('lib-no-results')).toBeVisible();
    await page.locator('[data-testid="lib-tabs"] [data-value="prompts"]').click();
    await expect(page.getByTestId('lib-prompt')).toHaveCount(1);

    await page.getByTestId('lib-collection').selectOption({ label: 'Temp folder' });
    await page.getByTestId('lib-collection-delete').click();
    await expect(page.getByTestId('toast-host')).toContainText('Collection deleted');
    await expect(page.getByTestId('lib-prompt')).toHaveCount(1);

    await page.getByPlaceholder('Search titles, objectives, prompts, models…').fill('nothing matches this');
    await expect(page.getByTestId('lib-no-results')).toBeVisible();
    await page.getByTestId('lib-empty-clear').click();
    await expect(page.getByTestId('lib-prompt')).toHaveCount(1);
  });
});
