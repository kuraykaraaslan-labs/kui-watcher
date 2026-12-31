import type { PublicItem } from './status_page.types';

const PIXELS_PER_LETTER = 6.6;
const COLOURS = { UP: '#1a7f37', DOWN: '#c62828', MAINTENANCE: '#8a6100', UNKNOWN: '#57606a' } as const;
const forXml = (text: string): string => text.replace(/\p{C}/gu, ' ').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** A small picture for a README: the name, and the uptime of 90 days or that it is down. */
export function badgeOf({ label, state, uptime }: Pick<PublicItem, 'label' | 'state' | 'uptime'>): string {
  const value = state === 'DOWN' ? 'down' : state === 'UNKNOWN' && uptime === '–' ? 'unknown' : uptime;
  const name = label.length > 40 ? `${label.slice(0, 39)}…` : label;
  const [left, right] = [name, value].map((text) => Math.ceil(text.length * PIXELS_PER_LETTER) + 12) as [number, number];
  // `textLength` keeps the words inside, whichever font the reader has.
  const words = (text: string, x: number, width: number): string => `<text x="${x + 6}" y="14" textLength="${width - 12}" lengthAdjust="spacingAndGlyphs">${forXml(text)}</text>`;
  const title = forXml(`${name}: ${value}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${left + right}" height="20" role="img" aria-label="${title}"><title>${title}</title><clipPath id="r"><rect width="${left + right}" height="20" rx="3"/></clipPath><g clip-path="url(#r)"><rect width="${left}" height="20" fill="#3d444d"/><rect x="${left}" width="${right}" height="20" fill="${COLOURS[state]}"/></g><g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">${words(name, 0, left)}${words(value, left, right)}</g></svg>`;
}
