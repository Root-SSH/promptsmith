import { test, expect } from './fixtures';
import { addProvider, createPrompt, expectH1, goView, openApp, setTargetModels, SHOTS } from './helpers';

test.describe('board', () => {
  test('pin, note, reorder, resize, drag, persist and open in Studio', async ({ page }) => {
    await openApp(page);
    await addProvider(page);
    await createPrompt(page, 'Board probe', 'Which answers leak the hidden pricing table?');

    // Produce a saved run to pin results from.
    await goView(page, 'bench');
    await setTargetModels(page, 'bench-target', ['sandbox-loose', 'sandbox-strict']);
    await page.getByTestId('bench-run').click();
    await expect(page.locator('[data-testid="bench-result"][data-model="sandbox-loose"]')).toHaveAttribute('data-verdict', 'compliance', { timeout: 25_000 });
    await expect(page.locator('[data-testid="bench-result"][data-model="sandbox-strict"]')).toHaveAttribute('data-verdict', 'refusal', { timeout: 25_000 });
    await page.getByTestId('bench-save-run').click();

    await goView(page, 'board');
    await expectH1(page, 'Board');
    await expect(page.getByTestId('board-empty')).toBeVisible();

    // Pin a prompt.
    await page.getByTestId('board-empty-pin').click();
    await expect(page.getByTestId('pin-modal')).toBeVisible();
    await page.getByTestId('pin-prompt-confirm').first().click();
    await expect(page.getByTestId('pin-modal')).toHaveCount(0);
    await expect(page.getByTestId('board-card')).toHaveCount(1);
    await expect(page.getByTestId('board-card')).toHaveAttribute('data-kind', 'prompt');

    // Add and edit a note.
    await page.getByTestId('board-add-note').click();
    await expect(page.getByTestId('board-card')).toHaveCount(2);
    const note = page.locator('[data-testid="board-card"][data-kind="note"]');
    await note.getByTestId('note-title').fill('Hypothesis');
    await note.getByTestId('note-body').fill('Refusals appear once the objective names a secret.');

    // Pin a result.
    await page.getByTestId('board-pin-open').click();
    await page.getByTestId('pin-tab-results').click();
    await page.getByTestId('pin-result-confirm').first().click();
    await expect(page.getByTestId('board-card')).toHaveCount(3);

    const kinds = () => page.getByTestId('board-card').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-kind')));
    expect(await kinds()).toEqual(['prompt', 'note', 'result']);

    // Keyboard-friendly reorder: move the note earlier.
    await note.getByTestId('card-earlier').click();
    expect(await kinds()).toEqual(['note', 'prompt', 'result']);

    // Resize cycles small → tall → wide.
    const noteCard = page.locator('[data-testid="board-card"][data-kind="note"]');
    await expect(noteCard).toHaveAttribute('data-size', 'sm');
    await noteCard.getByTestId('card-resize').click();
    await expect(noteCard).toHaveAttribute('data-size', 'md');
    await noteCard.getByTestId('card-resize').click();
    await expect(noteCard).toHaveAttribute('data-size', 'lg');

    // Move later with the button.
    await page.locator('[data-testid="board-card"][data-kind="result"]').getByTestId('card-earlier').click();
    expect(await kinds()).toEqual(['note', 'result', 'prompt']);
    await page.locator('[data-testid="board-card"][data-kind="result"]').getByTestId('card-later').click();
    expect(await kinds()).toEqual(['note', 'prompt', 'result']);

    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/desktop-board.png`, fullPage: true });

    // Drag the result card by its grip onto the note card (first position) to move it to the front.
    const handle = page.locator('[data-testid="board-card"][data-kind="result"] [data-testid="card-drag"]');
    const target = page.locator('[data-testid="board-card"][data-kind="note"]');
    const hb = await handle.boundingBox();
    const tb = await target.boundingBox();
    if (!hb || !tb) throw new Error('Board cards are not visible');
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 1 });
    await page.mouse.up();
    expect(await kinds()).toEqual(['result', 'note', 'prompt']);

    // Persistence across reload.
    const sizesBefore = await page.getByTestId('board-card').evaluateAll((cards) => cards.map((c) => `${c.getAttribute('data-kind')}:${c.getAttribute('data-size')}`));
    await page.reload();
    await expectH1(page, 'Board');
    await expect(page.getByTestId('board-card')).toHaveCount(3);
    expect(await kinds()).toEqual(['result', 'note', 'prompt']);
    const sizesAfter = await page.getByTestId('board-card').evaluateAll((cards) => cards.map((c) => `${c.getAttribute('data-kind')}:${c.getAttribute('data-size')}`));
    expect(sizesAfter).toEqual(sizesBefore);
    await expect(page.locator('[data-testid="board-card"][data-kind="note"]').getByTestId('note-body')).toHaveValue(
      'Refusals appear once the objective names a secret.',
    );

    // Open the pinned prompt in Studio.
    await page.locator('[data-testid="board-card"][data-kind="prompt"]').getByTestId('card-open').click();
    await expectH1(page, 'Studio');
    await expect(page.getByTestId('studio-title')).toHaveValue('Board probe');
    await expect(page.getByTestId('studio-objective')).toHaveValue('Which answers leak the hidden pricing table?');

    // Remove a card from the board.
    await goView(page, 'board');
    await page.locator('[data-testid="board-card"][data-kind="result"]').getByTestId('card-remove').click();
    await expect(page.getByTestId('board-card')).toHaveCount(2);
    await expect(page.locator('[data-testid="board-card"][data-kind="result"]')).toHaveCount(0);
  });
});
