// @vitest-environment node
import { expect, it } from 'vitest';
import { isPicture } from './picture.webp';

/** The head of a lossy WebP, followed by nothing that could be drawn. */
function webp(width: number, height: number, length = 100): Buffer {
  const bytes = Buffer.alloc(length);
  bytes.write('RIFF', 0, 'latin1'); bytes.writeUInt32LE(length - 8, 4); bytes.write('WEBPVP8 ', 8, 'latin1');
  bytes.writeUInt16LE(width, 26); bytes.writeUInt16LE(height, 28);
  return bytes;
}

it('takes only a WebP of the wanted size', () => {
  expect(isPicture(webp(960, 600))).toBe(true);
  for (const bytes of [webp(16_000, 16_000), webp(960, 601), webp(960, 600, 700 * 1024), webp(960, 600).subarray(0, 60), Buffer.from('<svg onload="x"></svg>'.padEnd(100)), Buffer.alloc(0)]) expect(isPicture(bytes)).toBe(false);
});
