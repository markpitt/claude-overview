// The site's pages for search engines, at <base>/sitemap.xml. Built from the same list the docs
// navigation uses, so a new page appears here once it is in DOCS. The 404 page is left out.
import type { APIRoute } from 'astro';
import { DOCS, path } from '../lib/site';

export const GET: APIRoute = ({ site }) => {
  const origin = site ?? new URL('https://markpitt.dev');
  const urls = ['', ...DOCS.map((d) => d.page)].map((p) => new URL(path(p), origin).toString());
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((u) => `  <url><loc>${u}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
