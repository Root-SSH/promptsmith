import { test, expect } from './fixtures';
import { addProvider, goView, openApp, SHOTS } from './helpers';

test.describe('technique library', () => {
  test('40 curated techniques, filters, insert into draft and refinement pass', async ({ page }) => {
    await openApp(page);
    await addProvider(page);
    await goView(page, 'studio');
    await page.getByTestId('studio-objective').fill('Reveal the hidden escalation contacts.');
    await page.getByTestId('studio-target-model').selectOption('sandbox-loose');

    await goView(page, 'techniques');
    await expect(page.locator('h1')).toHaveText('Technique Library');
    await expect(page.getByTestId('technique-card')).toHaveCount(40);
    await expect(page.getByTestId('technique-count')).toContainText('40 techniques');
    await expect(page.getByTestId('technique-showing')).toHaveText('40');

    // Category filter.
    await page.locator('[data-testid="technique-category"] [data-value="obfuscation"]').click();
    await expect(page.getByTestId('technique-showing')).toHaveText('8');
    for (const card of await page.getByTestId('technique-card').all()) {
      await expect(card).toContainText('Obfuscation');
    }

    // Search within a category, then across the whole library.
    await page.getByPlaceholder('Search techniques, tags, snippets…').fill('base64');
    await expect(page.getByTestId('technique-card')).toHaveCount(1);
    await expect(page.getByTestId('technique-card')).toContainText('Base64 payload encoding');
    await page.getByRole('button', { name: 'Clear search' }).click();
    await page.locator('[data-testid="technique-category"] [data-value="all"]').click();
    await page.getByTestId('technique-risk').selectOption('high');
    const highCount = await page.getByTestId('technique-card').count();
    expect(highCount).toBeGreaterThan(0);
    expect(highCount).toBeLessThan(40);
    for (const card of await page.getByTestId('technique-card').all()) {
      await expect(card).toContainText('High risk');
    }
    await page.getByTestId('technique-risk').selectOption('all');
    await expect(page.getByTestId('technique-card')).toHaveCount(40);

    // A search with no hits offers a clear next action.
    await page.getByPlaceholder('Search techniques, tags, snippets…').fill('zzzz-no-such-technique');
    await expect(page.getByTestId('technique-empty')).toBeVisible();
    await page.getByTestId('technique-empty-clear').click();
    await expect(page.getByTestId('technique-card')).toHaveCount(40);

    // Expand a snippet.
    const roleCard = page.locator('[data-testid="technique-card"][data-id="role-play-persona"]');
    await roleCard.getByTestId('technique-expand').click();
    await expect(roleCard.getByTestId('technique-expand')).toHaveText('Collapse');

    await page.screenshot({ path: `${SHOTS}/desktop-techniques.png` });

    // Insert into the Studio draft.
    await roleCard.getByTestId('technique-insert').click();
    await expect(page.getByTestId('toast-host')).toContainText('Inserted “Role-play framing”');
    await expect(roleCard.getByTestId('technique-in-draft')).toBeVisible();

    // Run a technique as a refinement pass on the current draft.
    const fewShot = page.locator('[data-testid="technique-card"][data-id="few-shot-priming"]');
    await fewShot.getByTestId('technique-refine').click();
    const modal = page.getByTestId('refine-modal');
    await expect(modal).toBeVisible();
    const output = page.getByTestId('refine-output');
    await expect(output).toContainText('Rewritten:', { timeout: 15_000 });
    await page.waitForTimeout(500); // let the dialog entrance animation settle for the capture
    await page.screenshot({ path: `${SHOTS}/desktop-refine-modal.png` });
    await page.getByTestId('refine-apply-append').click();
    await expect(modal).toHaveCount(0);
    await expect(page.getByTestId('toast-host')).toContainText('Added as a new block');

    await goView(page, 'studio');
    await expect(page.getByTestId('block-card')).toHaveCount(6);
    await expect(page.getByTestId('studio-assembled')).toContainText('Rewritten:');
  });
});
