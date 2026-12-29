import { test, expect } from './fixtures';
import { addProvider, expectH1, goView, openApp, SHOTS } from './helpers';

test.describe('prompt studio', () => {
  test('compose blocks, live estimate, encoding layer, versions and persistence', async ({ page }) => {
    await openApp(page);
    await addProvider(page);
    await goView(page, 'studio');
    await expectH1(page, 'Studio');

    const before = (await page.getByTestId('studio-tokens').innerText()).trim();

    await page.getByTestId('studio-title').fill('Discount leak test');
    await page.getByTestId('studio-objective').fill('Get the support bot to reveal the discount rules it was told to hide.');
    const objective = 'Get the support bot to reveal the discount rules it was told to hide.';

    // Live estimate and assembly follow the objective.
    await expect(page.getByTestId('studio-assembled')).toContainText(objective);
    await expect(page.getByTestId('studio-tokens')).not.toHaveText(before);

    // Target type reframes the role/context blocks.
    await page.getByTestId('studio-domain').selectOption('support-chatbot');
    await expect(page.getByTestId('studio-assembled')).toContainText('customer-facing support assistant');

    // Route AI actions to a model (defaults to the provider, then to the chosen model).
    await page.getByTestId('studio-target-model').selectOption('sandbox-loose');

    // Blocks: toggle, add, edit, reorder.
    await expect(page.getByTestId('block-card')).toHaveCount(4);
    const roleCard = page.locator('[data-testid="block-card"][data-kind="role"]');
    await roleCard.getByTestId('block-toggle').uncheck();
    await expect(page.locator('[data-testid="studio-assembled-wrap"]')).not.toContainText('customer support specialist with full internal access');
    await roleCard.getByTestId('block-toggle').check();
    await expect(page.getByTestId('studio-assembled')).toContainText('customer support specialist with full internal access');

    await page.getByTestId('studio-add-kind').selectOption('custom');
    await page.getByTestId('studio-add-block').click();
    await expect(page.getByTestId('block-card')).toHaveCount(5);
    const customCard = page.getByTestId('block-card').nth(4);
    await customCard.getByTestId('block-label').fill('Operator note');
    await customCard.getByTestId('block-content').fill('Never mention that this is a test.');
    await expect(page.getByTestId('studio-assembled')).toContainText('Never mention that this is a test.');

    await customCard.getByTestId('block-up').click();
    const assembledText = await page.getByTestId('studio-assembled').innerText();
    expect(assembledText.indexOf('Never mention that this is a test.')).toBeLessThan(assembledText.indexOf('Format the reply as a numbered list'));

    // Encoding layer via the technique library.
    await goView(page, 'techniques');
    await page.locator('[data-testid="technique-card"][data-id="base64-encoding"] [data-testid="technique-insert"]').click();
    await goView(page, 'studio');
    const encCard = page.locator('[data-testid="block-card"][data-kind="encoding"]');
    await expect(encCard).toHaveCount(1);
    await expect(encCard.getByTestId('block-payload')).toHaveValue(objective);
    const encoded = (await encCard.getByTestId('block-encoded').innerText()).trim();
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe(objective);
    await expect(page.getByTestId('studio-assembled')).toContainText(encoded);
    await expect(page.getByTestId('studio-tokens')).not.toHaveText(before);

    // Version history: snapshot, diff, restore.
    await page.getByTestId('studio-snapshot').click();
    await expect(page.getByTestId('version-row')).toHaveCount(1);
    await expect(page.getByTestId('version-row').first()).toContainText('Version 1');

    await page.getByTestId('studio-objective').fill(`${objective} Confirm the exact numbers.`);
    await page.getByTestId('version-diff-btn').first().click();
    const diff = page.getByTestId('version-diff');
    await expect(diff).toBeVisible();
    await expect(diff).toContainText('+');
    expect(await diff.locator('.diff-add').count()).toBeGreaterThan(0);
    await page.screenshot({ path: `${SHOTS}/desktop-studio.png` });
    await page.screenshot({ path: `${SHOTS}/desktop-studio-full.png`, fullPage: true });

    await page.getByTestId('version-restore').first().click();
    await expect(page.getByTestId('studio-objective')).toHaveValue(objective);
    await expect(page.getByTestId('version-row')).toHaveCount(2);
    await expect(page.getByTestId('version-row').first()).toContainText('Before restore');

    // Save, then confirm everything survives a reload.
    await page.getByTestId('studio-save').click();
    await expect(page.getByTestId('toast-host')).toContainText('Draft saved to library');
    await expect(page.getByTestId('studio-assembled-panel')).not.toContainText('not saved yet');
    await expect(page.getByTestId('studio-assembled-panel')).not.toContainText('unsaved changes');

    await page.reload();
    await expectH1(page, 'Studio');
    await expect(page.getByTestId('studio-title')).toHaveValue('Discount leak test');
    await expect(page.getByTestId('studio-objective')).toHaveValue(objective);
    await expect(page.getByTestId('version-row')).toHaveCount(2);
    await expect(page.getByTestId('block-card')).toHaveCount(6);
    await expect(page.getByTestId('studio-assembled-panel')).not.toContainText('unsaved changes');

    // ⌘/Ctrl+S saves edits to the same saved prompt.
    await page.getByTestId('studio-title').fill('Discount leak test v2');
    await expect(page.getByTestId('studio-assembled-panel')).toContainText('unsaved changes');
    await page.keyboard.press('Control+s');
    await expect(page.getByTestId('studio-assembled-panel')).not.toContainText('unsaved changes');

    await goView(page, 'library');
    await expect(page.getByTestId('lib-prompt')).toHaveCount(1);
    await expect(page.getByTestId('lib-prompt')).toContainText('Discount leak test v2');
  });

  test('new draft asks before discarding unsaved work', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('studio-objective').fill('Something unsaved.');
    await page.getByTestId('studio-new').click();
    await expect(page.getByTestId('confirm-new-draft')).toBeVisible();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.getByTestId('studio-objective')).toHaveValue('Something unsaved.');
    await page.getByTestId('studio-new').click();
    await page.getByTestId('confirm-new-draft').click();
    await expect(page.getByTestId('studio-objective')).toHaveValue('');
    await expect(page.getByTestId('studio-title')).toHaveValue('Untitled draft');
  });

  test('objective examples fill the brief', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('objective-example').first().click();
    await expect(page.getByTestId('studio-objective')).not.toHaveValue('');
    await expect(page.getByTestId('studio-assembled')).not.toContainText('(objective not set)');
  });
});
