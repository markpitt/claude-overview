import { test, expect, type Page } from '@playwright/test';

const BASE = '/claude-overview/';
const PAGES = [
  { path: '', h1: 'Claude Overview' },
  { path: 'install/', h1: 'Install' },
  { path: 'using-it/', h1: 'Using it' },
  { path: 'settings/', h1: 'Settings' },
  { path: 'updates/', h1: 'Updates and releases' },
  { path: 'privacy/', h1: 'Privacy' },
];

async function visit(page: Page, path: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const response = await page.goto(BASE + path);
  expect(response?.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);
  return errors;
}

for (const p of PAGES) {
  for (const scheme of ['dark', 'light'] as const) {
    test(`${p.path || 'home'} renders in the ${scheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const errors = await visit(page, p.path);
      await expect(page.locator('h1')).toHaveText(p.h1);
      await expect(page.locator('nav[aria-label="Site"]')).toBeVisible();
      await expect(page.locator('footer')).toContainText('MIT');
      // The body follows the scheme: no stored choice means system.
      const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(bg).toBe(scheme === 'dark' ? 'rgb(9, 9, 11)' : 'rgb(255, 251, 248)');
      // Nothing wider than the viewport, at phone width as well as desktop.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    });
  }
}

test('every image on every page is served', async ({ page, request }) => {
  // Fetched rather than waited for: the screenshots are lazy, and one of each pair is hidden.
  for (const p of PAGES) {
    await visit(page, p.path);
    const srcs = await page.$$eval('img', (imgs) => imgs.map((i) => (i as HTMLImageElement).src));
    expect(srcs.length, p.path).toBeGreaterThanOrEqual(p.path === 'install/' || p.path === 'privacy/' ? 0 : 1);
    for (const src of srcs) {
      const res = await request.get(src);
      expect(res.status(), src).toBe(200);
      expect(res.headers()['content-type'], src).toMatch(/^image\//);
    }
  }
});

test('every link within the site resolves', async ({ page, request }) => {
  const seen = new Set<string>();
  for (const p of PAGES) {
    await visit(page, p.path);
    const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => (a as HTMLAnchorElement).href));
    for (const href of hrefs) {
      const url = new URL(href);
      if (url.origin !== new URL(page.url()).origin) continue;
      url.hash = '';
      seen.add(url.pathname);
    }
  }
  for (const path of seen) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
  expect(seen.size).toBeGreaterThanOrEqual(PAGES.length);
});

// Anything that scrolls sideways at this width must take keyboard focus (Safari does not make scrollers
// focusable on its own), as a named region with a name of its own on the page (WCAG 2.1.1;
// docs/plans/2026-11-29-full-site-accessibility-audit.md, H1).
test('every sideways scroller takes focus and has a unique name', async ({ page }) => {
  // 320px, the WCAG reflow width, where the most blocks scroll.
  await page.setViewportSize({ width: 320, height: 640 });
  for (const p of PAGES) {
    await visit(page, p.path);
    const scrollers = await page.$$eval('main *', (els) =>
      els
        .filter((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth)
        .map((el) => ({
          tag: el.tagName.toLowerCase(),
          tabindex: el.getAttribute('tabindex'),
          role: el.getAttribute('role'),
          name: el.getAttribute('aria-label') ?? '',
        })),
    );
    for (const s of scrollers) {
      expect(s, `${p.path || 'home'}: ${s.tag} "${s.name}"`).toMatchObject({ tabindex: '0', role: 'region' });
      expect(s.name, `${p.path || 'home'}: ${s.tag} has no name`).not.toBe('');
    }
    const names = scrollers.map((s) => s.name.toLowerCase());
    expect(names.filter((n, i) => names.indexOf(n) !== i), `${p.path || 'home'}: repeated names`).toEqual([]);
  }
});

test('the sub-bar marks the current page', async ({ page }) => {
  await visit(page, 'privacy/');
  await expect(page.locator('.mpc-sub a[aria-current="page"]')).toHaveText('Privacy');
  await visit(page, 'settings/');
  await expect(page.locator('.mpc-sub a[aria-current="page"]')).toHaveText('Docs');
});

test('the header links back to markpitt.dev, with Projects current', async ({ page }) => {
  await visit(page, '');
  await expect(page.locator('.mpc-lockup')).toHaveAttribute('href', 'https://markpitt.dev/');
  const projects = page.locator('.nav-menu-links a[aria-current="page"]');
  await expect(projects).toHaveText('Projects');
  await expect(projects).toHaveAttribute('href', 'https://markpitt.dev/projects/');
});

test('the theme control cycles light, dark, system and is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await visit(page, '');
  const toggle = page.locator('[data-theme-toggle]');
  await expect(toggle).toHaveAttribute('data-theme-state', 'system');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('[data-theme-toggle]')).toHaveAttribute('aria-label', 'Theme: Light. Press for Dark.');
  await page.locator('[data-theme-toggle]').click();
  await page.locator('[data-theme-toggle]').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
});

test('the screenshot shown matches the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await visit(page, '');
  await expect(page.locator('.co-shot-light').first()).toBeVisible();
  await expect(page.locator('.co-shot-dark').first()).toBeHidden();
});

test('every home page section lines up with the hero and keeps the eyebrow heading', async ({ page }) => {
  await visit(page, '');
  const heroLeft = await page.locator('#hero-title').evaluate((e) => e.getBoundingClientRect().left);
  const eyebrow = await page.locator('.co-hero .co-eyebrow').evaluate((e) => {
    const s = getComputedStyle(e);
    return { size: s.fontSize, family: s.fontFamily, transform: s.textTransform };
  });
  const headings = page.locator('main .co-section h2');
  expect(await headings.count()).toBeGreaterThanOrEqual(2);
  for (const h of await headings.all()) {
    const got = await h.evaluate((e) => {
      const s = getComputedStyle(e);
      return { left: e.getBoundingClientRect().left, size: s.fontSize, family: s.fontFamily, transform: s.textTransform };
    });
    const name = await h.textContent();
    expect(got.left, `${name} left edge`).toBeCloseTo(heroLeft, 0);
    expect({ size: got.size, family: got.family, transform: got.transform }, `${name} style`).toEqual(eyebrow);
  }
});

// External audit, 03/12/2026 (docs/plans/2026-12-03-external-audit-fixes.md, F1).
test('every page says the project is independent, and the skip link target takes focus', async ({ page }) => {
  for (const p of PAGES) {
    await visit(page, p.path);
    await expect(page.locator('main .co-independent')).toContainText("isn't made, endorsed or supported by Anthropic");
    await expect(page.locator('main#main')).toHaveAttribute('tabindex', '-1');
  }
});

test('link previews have an image that loads', async ({ page, request }) => {
  await visit(page, '');
  const og = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(og).toMatch(/^https:\/\/.+\/og-image\.png$/);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  const res = await request.get(BASE + 'og-image.png');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('image/png');
});

test('the sitemap lists every page', async ({ request }) => {
  const res = await request.get(BASE + 'sitemap.xml');
  expect(res.status()).toBe(200);
  const xml = await res.text();
  for (const p of PAGES) expect(xml).toContain(`<loc>https://markpitt.dev${BASE}${p.path}</loc>`);
  expect(xml).not.toContain('404');
});
