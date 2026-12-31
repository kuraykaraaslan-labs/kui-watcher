import { PICTURE_HEIGHT, PICTURE_WIDTH } from '@/modules/browser/browser.types';

const MOST_BYTES = 600 * 1024;

/** The process with the browser opens pages of strangers, so what it hands over is looked at: a WebP of exactly the wanted size. It is never decoded here. */
export function isPicture(bytes: Buffer): boolean {
  if (bytes.length < 30 || bytes.length > MOST_BYTES || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') return false;
  if (bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  const kind = bytes.toString('latin1', 12, 16);
  const size = kind === 'VP8 ' ? [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff] : kind === 'VP8X' ? [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1] : [];
  return size[0] === PICTURE_WIDTH && size[1] === PICTURE_HEIGHT;
}
