/** Only web links may be opened; anything else (file:, javascript:, a custom scheme) is not. */
export function isWebUrl(href: string): boolean {
  return /^https?:\/\/\S/i.test(href.trim());
}
