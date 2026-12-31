import { PNG } from 'pngjs';

/** A picture as a small grid of average colours: enough to see that it is another one, and small enough to keep. */
const CELLS = 48;
/** Of 255. Letters are drawn a little differently from time to time. */
const SAME_COLOUR = 8;

/** As many as a picture of a page may have, with some room. */
const MOST_PIXELS = 12_000_000;

export function printOf(png: Buffer): string {
  // Its size stands at the beginning, before anything is unpacked.
  if (png.length < 24 || png.readUInt32BE(16) * png.readUInt32BE(20) > MOST_PIXELS) throw new Error('This picture is too large');
  const { width, height, data } = PNG.sync.read(png);
  const [sums, counts] = [new Float64Array(CELLS * CELLS * 3), new Uint32Array(CELLS * CELLS)];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = Math.floor((y * CELLS) / height) * CELLS + Math.floor((x * CELLS) / width);
      const at = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) sums[cell * 3 + c]! += data[at + c]!;
      counts[cell]!++;
    }
  }
  return Buffer.from(sums.map((sum, index) => Math.round(sum / Math.max(1, counts[Math.floor(index / 3)]!)))).toString('base64');
}

/** How many percent of the cells differ. */
export function differenceOf(a: string, b: string): number {
  const [one, two] = [Buffer.from(a, 'base64'), Buffer.from(b, 'base64')];
  if (one.length !== two.length || one.length === 0) return 100;
  let different = 0;
  for (let i = 0; i < one.length; i += 3) if ([0, 1, 2].some((c) => Math.abs(one[i + c]! - two[i + c]!) > SAME_COLOUR)) different++;
  return (different * 300) / one.length;
}
