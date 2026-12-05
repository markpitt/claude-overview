// The docs nav's data shapes, and the script that marks the section or member being read.
//
// Part of the site chrome kit (personal-brand designs/site-chrome/). Do not edit a copy.

/** One docs page in the nav. */
export interface DocsLink {
  href: string;
  label: string;
  /** Marks the link as the current page; its sections nest under it. */
  current?: boolean;
}

/** One member of a section, such as a method on an API page. */
export interface DocsMember {
  /** The id of the member's heading on the page. */
  id: string;
  text: string;
  /** How many overloads share the name. Shown as ×N when more than one. */
  count?: number;
}

/** One section of the current page: an `h2` with an id. */
export interface DocsSection {
  /** The id of the section's `h2`. */
  id: string;
  text: string;
  members?: DocsMember[];
}

/**
 * Marks the nav link whose section or member is being read with `aria-current="location"`. The
 * reading line is the page's `scroll-padding-top`, which clears the sticky header and the stuck
 * section heading, so a member you jump to is current straight away. When the nav scrolls on its
 * own, it moves (not the page) to keep the current link in view. Nothing animates.
 */
export function initDocsNav(): void {
  const nav = document.querySelector<HTMLElement>('[data-mpc-docs]');
  if (!nav) return;
  const targets = [...nav.querySelectorAll<HTMLAnchorElement>('.mpc-docs-sections a[href^="#"]')]
    .map((link) => ({ link, heading: document.getElementById(decodeURIComponent(link.hash.slice(1))) }))
    .filter((t): t is { link: HTMLAnchorElement; heading: HTMLElement } => t.heading !== null)
    .sort((a, b) => (a.heading.compareDocumentPosition(b.heading) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  if (targets.length === 0) return;

  let current: HTMLAnchorElement | undefined;
  let queued = false;

  const keepInView = (link: HTMLAnchorElement) => {
    if (nav.scrollHeight <= nav.clientHeight) return;
    const box = nav.getBoundingClientRect();
    const item = link.getBoundingClientRect();
    const margin = 24;
    if (item.top < box.top + margin) nav.scrollTop -= box.top + margin - item.top;
    else if (item.bottom > box.bottom - margin) nav.scrollTop += item.bottom - (box.bottom - margin);
  };

  const update = () => {
    queued = false;
    const line = (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) + 1;
    const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    let next: HTMLAnchorElement | undefined;
    for (const t of targets) {
      const top = t.heading.getBoundingClientRect().top;
      // At the end of the page the last sections may never reach the line: count any on screen.
      if (top <= line || (atEnd && top < window.innerHeight)) next = t.link;
      else break;
    }
    if (next === current) return;
    current?.removeAttribute('aria-current');
    current = next;
    if (current) {
      current.setAttribute('aria-current', 'location');
      keepInView(current);
    }
  };

  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue);
  window.addEventListener('hashchange', queue);
  update();
}
