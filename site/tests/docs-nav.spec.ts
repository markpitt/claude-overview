import { test, expect, type Page } from '@playwright/test';

// The docs nav (the chrome kit's DocsNav) and sticky section headings. The kit's full checks run
// in sharp-squad's site tests; these confirm this site is wired to it.
const BASE = '/claude-overview/';
const DOCS_PAGE = 'settings/';
const API_PAGE: string | null = null;

async function open(page: Page, path: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + path);
  await page.evaluate(() => document.fonts.ready);
  return errors;
}

test.describe('wide screens', () => {
  test.skip(({ isMobile }) => isMobile, 'the nested list shows beside the page only');

  test('a docs page lists its own sections, and every one is a heading on the page', async ({ page }) => {
    const errors = await open(page, DOCS_PAGE);
    const listed = await page.locator('.mpc-docs-section').evaluateAll((as) => as.map((a) => [(a as HTMLAnchorElement).hash.slice(1), a.textContent!.trim()]));
    const headings = await page.locator('.mpc-docs-content h2').evaluateAll((hs) => hs.map((h) => [h.id, h.textContent!.trim()]));
    expect(listed.length).toBeGreaterThan(1);
    expect(listed).toEqual(headings);
    expect(errors).toEqual([]);
  });

  test('a jump lands below the stuck heading, and its section is marked', async ({ page }) => {
    await open(page, DOCS_PAGE);
    const link = page.locator('.mpc-docs-section').nth(1);
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'location');
    const header = (await page.locator('.mpc-top').boundingBox())!;
    const target = (await page.locator(`[id="${(await link.getAttribute('href'))!.slice(1)}"]`).boundingBox())!;
    expect(target.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
  });

  test('an API page lists its members by name under API reference, and hides the in-page list', async ({ page }) => {
    test.skip(API_PAGE === null, 'no API reference');
    await open(page, API_PAGE!);
    const api = page.locator('.mpc-docs-list > li', { has: page.locator('> a[aria-current="page"]') });
    await expect(api.locator('> a')).toHaveText('API reference');
    const members = await api.locator('.mpc-docs-members code').allTextContents();
    expect(members.length).toBeGreaterThan(0);
    for (const m of members) expect(m, 'names only, no parameter list').not.toContain('(');
    for (const hash of await api.locator('.mpc-docs-sections a').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).hash)))
      await expect(page.locator(`[id="${decodeURIComponent(hash.slice(1))}"]`), hash).toHaveCount(1);
    await expect(page.locator('.api-toc')).toBeHidden();
  });
});

test.describe('phones', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone layout');

  test('the nav is a row without sections, and nothing scrolls sideways at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await open(page, API_PAGE ?? DOCS_PAGE);
    await expect(page.locator('.mpc-docs-sections')).toBeHidden();
    if (API_PAGE) await expect(page.locator('.api-toc')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});
