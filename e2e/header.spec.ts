import { expect, test } from '@playwright/test';
import { openMap, t } from './helpers.ts';

for (const width of [700, 820, 949, 950, 1024, 1199, 1200, 1280]) {
  test(`the name, the state and every button fit in the header at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await openMap(page, t('root', t('a', t('b'))));
    await expect(page.locator('.save-state')).toHaveText('Saved');
    const cut = await page.locator('header.bar').evaluate(header => {
      const isCut = (part: Element) => {
        const { left, right } = part.getBoundingClientRect();
        return left < 0 || right > window.innerWidth || part.scrollWidth > part.clientWidth + 1;
      };
      return [...header.querySelectorAll('button, .title, .save-state')].filter(isCut).map(part => part.textContent);
    });
    expect(cut).toEqual([]);
  });
}
