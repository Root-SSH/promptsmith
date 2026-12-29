import { test as base, expect } from '@playwright/test';

/**
 * Every test fails if the browser logs a console error or throws an uncaught
 * page error. The list is checked after the test body finishes.
 */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
      });
      page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
      await use(errors);
      expect(errors, 'the browser console must stay clean').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
