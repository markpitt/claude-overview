# Site chrome kit

The markpitt.dev header, project sub-bar, footer, theme control, tokens, fonts and icons, as Astro
components. The main site and every project site render their chrome from this one kit, so the
nav cannot drift between them.

This folder is the source. `node designs/build.mjs` copies it to `designs/generated/site-chrome/`
with the brand's `tokens.css` added, and `--check` fails if the copy is stale or a stylesheet or
component hard-codes a colour. The generated folder is what the sites take: the monorepo holds one
copy at `site-chrome/`, and each release ships that copy into the twin as `src/chrome/`. Change
the source here, rebuild, then refresh the monorepo copy with `mise run chrome:refresh`.

## Use

```astro
---
import ThemeScript from '../chrome/ThemeScript.astro';
import Header from '../chrome/Header.astro';
import SubBar from '../chrome/SubBar.astro';
import Footer from '../chrome/Footer.astro';
import '../chrome/fonts.css';
import '../chrome/tokens.css';
import '../chrome/chrome.css';
---
<html lang="en-GB">
  <head><ThemeScript /></head>
  <body>
    <a class="mpc-skip" href="#main">Skip to content</a>
    <Header current="projects" />
    <SubBar name="claude-overview" href="/claude-overview/" links={[{ href: '/claude-overview/install/', label: 'Install' }]} />
    <main id="main">…</main>
    <Footer licence="MIT" repo="markpitt/claude-overview" />
  </body>
</html>
```

| File | What it is |
| --- | --- |
| `Header.astro` | Lockup, site nav, theme control and the collapsed menu. Props: `home` (the main site's origin, default `https://markpitt.dev`), `local` (true on the main site's home page, so section links are in-page anchors), `current` (`skills` or `projects`), `position` (`sticky` by default, `fixed` on the main site). |
| `SubBar.astro` | A project's name and its own links. Props: `name`, `href`, `links` (`{ href, label, current? }`), `label`. |
| `Footer.astro` | Name on the left; licence and repository on the right, or the default slot instead. Props: `home`, `local`, `licence`, `repo`. |
| `DocsNav.astro` | A project site's docs list, beside each docs page. The current page's sections (and an API page's members) nest under its link; the one being read is marked. Props: `links` (`{ href, label, current? }`), `sections` (`{ id, text, members?: { id, text, count? }[] }`), `title` (default `Docs`). See "Docs pages" below. |
| `docs-nav.ts` | The nav's types and the script that marks the section or member being read. `DocsNav.astro` loads it. |
| `docs-sections.ts` | `headingSections(html)`: gives each plain `h2` in a page's rendered HTML an id and returns the sections for `DocsNav`, at build time. |
| `ThemeScript.astro` | The blocking theme script for `<head>`: same `theme` key and cycle as the main site. System is the absence of `data-theme`. |
| `nav.ts` | The site nav, in order. Adding an item moves the collapse width in `chrome.css`: re-measure it. |
| `chrome.css` | The chrome's styles, tokens only, every rule scoped to a chrome element. |
| `tokens.css` | Generated: the brand tokens, dark by default, light under `[data-theme="light"]` and under a light system preference when no theme is chosen. |
| `fonts.css`, `fonts/` | Inter and JetBrains Mono, self-hosted, OFL. |
| `icons/` | Mark, wordmark, menu and theme icons, inlined by the components. |

## Docs pages

A project site's docs layout puts `DocsNav` in its right-hand column and marks the page's prose
with `mpc-docs-content`:

```astro
---
import DocsNav from '../chrome/DocsNav.astro';
import { headingSections } from '../chrome/docs-sections';
const page = headingSections(await Astro.slots.render('default'));
---
<div class="doc-body">
  <article class="prose mpc-docs-content" set:html={page.html} />
  <DocsNav links={links} sections={Astro.props.sections ?? page.sections} />
</div>
```

- **Sections.** The docs layout renders its slot to HTML, passes it through
  `headingSections`, and gives the result to the article (`set:html`) and its `sections` to the
  nav, so the list always matches the page. An API page passes its own `sections` instead, with
  each section's `members` by name only and `count` for overloads.
- **Sticky headings.** Inside `mpc-docs-content`, every `h2` with an id sticks under the header
  with the page background behind it. Headings without an id (such as an in-page "On this page"
  title) scroll as normal. The page's `scroll-padding-top` grows to clear the header and a stuck
  heading, so an in-page jump lands below both. This rule wins over a site's own
  `html { scroll-padding-top }`, which can stay for its other pages.
- **The current section.** The script marks the section or member whose heading has reached the
  reading line with `aria-current="location"` and an orange bar, and scrolls the nav (never the
  page) to keep it in view. Without JavaScript nothing is marked.
- **Phones.** Below 760px the nav is a row of links above the page, nothing sticks in it, and the
  nested sections are hidden. Below 480px of height, headings stop sticking.
- **Measurements.** `--mpc-header-h` (67px) and `--mpc-docs-h2-h` (52px, a 28px `h2` with its
  padding) are on `:root` in `chrome.css`. A site whose `h2` is a different size sets
  `--mpc-docs-h2-h` itself.
