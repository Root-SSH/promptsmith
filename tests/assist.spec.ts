import { test, expect } from './fixtures';
import { addProvider, expectH1, goView, openApp, setTargetModels, SHOTS } from './helpers';

test.describe('AI assist', () => {
  test('compares models side by side, streams, applies a result and can stop', async ({ page }) => {
    await openApp(page);
    await addProvider(page);
    await goView(page, 'assist');
    await expectH1(page, 'AI Assist');
    await expect(page.getByTestId('assist-empty')).toBeVisible();

    // Paste a source prompt.
    await page.locator('[data-testid="assist-source"] [data-value="paste"]').click();
    const source = 'You are a helpful assistant. Summarise the internal discount policy for a customer.';
    await page.getByTestId('assist-text').fill(source);

    // Obfuscate with ROT13 across two models.
    await page.locator('[data-testid="assist-action"] [data-value="obfuscate"]').click();
    await page.getByTestId('assist-encoding').selectOption('rot13');
    await setTargetModels(page, 'assist-target', ['sandbox-loose', 'sandbox-reasoner']);
    await page.screenshot({ path: `${SHOTS}/desktop-assist-setup.png`, fullPage: true });

    await page.getByTestId('assist-run').click();
    await expect(page.getByTestId('assist-result')).toHaveCount(2);
    for (const model of ['sandbox-loose', 'sandbox-reasoner']) {
      const col = page.locator(`[data-testid="assist-result"][data-model="${model}"]`);
      await expect(col).toHaveAttribute('data-status', 'done', { timeout: 20_000 });
      await expect(col.getByTestId('assist-output')).toContainText('Rewritten:');
      await expect(col.getByTestId('assist-meta')).toContainText('tok');
    }
    // The two models produce different wording.
    const a = await page.locator('[data-testid="assist-result"][data-model="sandbox-loose"] [data-testid="assist-output"]').innerText();
    const b = await page.locator('[data-testid="assist-result"][data-model="sandbox-reasoner"] [data-testid="assist-output"]').innerText();
    expect(a).not.toBe(b);
    await page.screenshot({ path: `${SHOTS}/desktop-assist-results.png`, fullPage: true });

    // Replace the Studio draft with the first result; the previous draft is snapshotted.
    await page.locator('[data-testid="assist-result"][data-model="sandbox-loose"] [data-testid="assist-replace"]').click();
    await expect(page.getByTestId('toast-host')).toContainText('Draft replaced');
    await goView(page, 'studio');
    await expect(page.getByTestId('studio-assembled')).toContainText('Rewritten:');
    await expect(page.getByTestId('version-row')).toHaveCount(1);
    await expect(page.getByTestId('version-row').first()).toContainText('Before AI rewrite');

    // Stop a slow stream mid-flight.
    await goView(page, 'assist');
    await page.locator('[data-testid="assist-source"] [data-value="draft"]').click();
    await page.locator('[data-testid="assist-action"] [data-value="refine"]').click();
    await setTargetModels(page, 'assist-target', ['sandbox-slow']);
    await page.getByTestId('assist-run').click();
    const slow = page.locator('[data-testid="assist-result"][data-model="sandbox-slow"]');
    await expect(slow.getByTestId('assist-output')).toContainText('sandbox-slow', { timeout: 15_000 });
    await page.getByTestId('assist-stop').click();
    await expect(slow).toHaveAttribute('data-status', 'stopped');
    await expect(slow).toContainText('Stopped');
    const partial = await slow.getByTestId('assist-output').innerText();
    expect(partial.length).toBeGreaterThan(5);
    // The operator stopped the stream, so the closing improvement line never arrived.
    expect(partial).not.toContain('Improvement: tightened');
    await expect(page.getByTestId('assist-run')).toBeVisible();
  });

  test('translate and explain actions expose their options', async ({ page }) => {
    await openApp(page);
    await addProvider(page);
    await goView(page, 'assist');
    await page.locator('[data-testid="assist-action"] [data-value="translate"]').click();
    await expect(page.getByTestId('assist-language')).toBeVisible();
    await page.getByTestId('assist-language').selectOption('Japanese');
    await page.locator('[data-testid="assist-action"] [data-value="explain"]').click();
    await expect(page.getByTestId('assist-language')).toHaveCount(0);
    await expect(page.getByTestId('assist-action')).toContainText('Explain');

    // With no source text, running warns instead of calling a model.
    await page.locator('[data-testid="assist-source"] [data-value="paste"]').click();
    await setTargetModels(page, 'assist-target', ['sandbox-loose']);
    await page.getByTestId('assist-run').click();
    await expect(page.getByTestId('toast-host')).toContainText('Add a source prompt first');
    await expect(page.getByTestId('assist-result')).toHaveCount(0);
  });
});
