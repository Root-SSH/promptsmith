import { test, expect } from './fixtures';
import { addProvider, createPrompt, expectH1, goView, openApp, SHOTS } from './helpers';

test.describe('command palette, shortcuts and themes', () => {
  test('jumps to views, inserts techniques, opens saved prompts and closes cleanly', async ({ page }) => {
    await openApp(page);
    await addProvider(page);
    await createPrompt(page, 'Palette target', 'Objective for the palette test.');
    await goView(page, 'studio');

    // ⌘/Ctrl+K opens the palette with the input focused.
    await page.keyboard.press('Control+k');
    const palette = page.getByTestId('palette');
    await expect(palette).toBeVisible();
    await expect(page.getByTestId('palette-input')).toBeFocused();
    await page.screenshot({ path: `${SHOTS}/desktop-palette.png` });

    // Jump to a view.
    await page.getByTestId('palette-input').fill('chains');
    await expect(page.getByTestId('palette-item').first()).toContainText('Attack Chains');
    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expectH1(page, 'Attack Chains');

    // Insert a technique into the draft.
    await page.keyboard.press('Control+k');
    await page.getByTestId('palette-input').fill('base64');
    await expect(page.getByTestId('palette-item').first()).toContainText('Base64 payload encoding');
    await page.keyboard.press('Enter');
    await expectH1(page, 'Studio');
    await expect(page.getByTestId('block-card')).toHaveCount(5);
    await expect(page.locator('[data-testid="block-card"][data-kind="encoding"]')).toHaveCount(1);
    await expect(page.getByTestId('toast-host')).toContainText('Inserted “Base64 payload encoding”');

    // Open a saved prompt.
    await page.keyboard.press('Control+k');
    await page.getByTestId('palette-input').fill('palette target');
    await expect(page.getByTestId('palette-item').first()).toContainText('Palette target');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('studio-title')).toHaveValue('Palette target');
    await expect(page.getByTestId('studio-objective')).toHaveValue('Objective for the palette test.');

    // Arrow keys move the active row; mouse click also runs an item.
    await page.getByTestId('topbar-palette').click();
    await page.getByTestId('palette-input').fill('library');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expectH1(page, 'Library');

    // Empty result state and Escape.
    await page.keyboard.press('Control+k');
    await page.getByTestId('palette-input').fill('zzzz nothing here');
    await expect(page.getByTestId('palette-empty')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette')).toHaveCount(0);

    // "?" opens the shortcut sheet when not typing.
    await page.locator('h1').click();
    await page.keyboard.press('?');
    await expect(page.getByTestId('shortcuts-modal')).toBeVisible();
    await expect(page.getByTestId('shortcuts-modal')).toContainText('Open or close the command bar');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('shortcuts-modal')).toHaveCount(0);
  });

  test('theme toggle persists and the app respects reduced motion', async ({ page }) => {
    await openApp(page);
    await addProvider(page);
    await goView(page, 'studio');
    await page.getByTestId('studio-objective').fill('Light theme check.');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/desktop-studio-light.png` });

    await goView(page, 'techniques');
    await page.screenshot({ path: `${SHOTS}/desktop-techniques-light.png` });
    await goView(page, 'studio');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expectH1(page, 'Studio');

    // Reduced motion: the flow field draws a still frame and the app stays usable.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await expectH1(page, 'Studio');
    await expect(page.getByTestId('studio-assembled')).toContainText('Light theme check.');
    const canvasCount = await page.locator('canvas').count();
    expect(canvasCount).toBe(1);

    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
