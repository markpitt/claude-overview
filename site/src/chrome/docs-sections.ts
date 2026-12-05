// A docs page's sections, read from its rendered HTML at build time, so the nav cannot drift from
// the page. Every plain `h2` (no attributes but Astro's own) gets an id from its text, and an `h2`
// that already has an id keeps it. Headings with other attributes but no id (a class, say) are
// left alone and not listed.
//
// Part of the site chrome kit (personal-brand designs/site-chrome/). Do not edit a copy.
import type { DocsSection } from './docs-nav';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };

/** The heading's text: tags removed, the common entities decoded, white space collapsed. */
export function headingText(inner: string): string {
  return inner
    .replace(/<[^>]*>/g, '')
    .replace(/&(#39|amp|lt|gt|quot|apos|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/\s+/g, ' ')
    .trim();
}

/** A lower-case, hyphenated id from a heading's text. */
export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

/** The page's HTML with an id on each plain `h2`, and the sections the nav lists, in order. */
export function headingSections(html: string): { html: string; sections: DocsSection[] } {
  const sections: DocsSection[] = [];
  const used = new Set<string>([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const out = html.replace(/<h2(\s[^>]*)?>([\s\S]*?)<\/h2>/g, (whole, attrs: string | undefined, inner: string) => {
    const text = headingText(inner);
    const existing = attrs ? /\sid="([^"]+)"/.exec(attrs)?.[1] : undefined;
    if (existing) {
      sections.push({ id: existing, text });
      return whole;
    }
    // Astro's scoping attributes (data-astro-cid-*) still count as plain.
    if (attrs && attrs.replace(/\sdata-astro-[\w-]+(="[^"]*")?/g, '').trim()) return whole;
    let id = slug(text);
    for (let n = 2; used.has(id); n++) id = `${slug(text)}-${n}`;
    used.add(id);
    sections.push({ id, text });
    return `<h2 id="${id}"${attrs ?? ''}>${inner}</h2>`;
  });
  return { html: out, sections };
}
