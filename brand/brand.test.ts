import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ARMS, COLORS, FORK, STEM, STROKE_WIDTH } from './geometry.mjs';
import { SVG_FILES } from './render.mjs';

it('the arms leave the middle of the stem at exactly 45 degrees', () => {
  expect(FORK.y).toBe(STEM.y + STEM.height / 2);
  for (const arm of ARMS) expect(Math.abs(arm.y - FORK.y)).toBe(arm.x - FORK.x);
  expect(STROKE_WIDTH / 64).toBeGreaterThanOrEqual(0.105);
  expect(STROKE_WIDTH / 64).toBeLessThanOrEqual(0.11);
});

it.each(Object.entries(SVG_FILES))('%s is what the generator writes (npm run brand:build)', (file, content) => {
  expect(readFileSync(file, 'utf8')).toBe(content);
});

/** Every sibling's second tone, from the logo rules of the family. */
const SIBLINGS = ['#FFB020', '#ef4444', '#06b6d4', '#22c55e', '#8b5cf6', '#ec4899', '#f97316', '#d946ef', COLORS.toneOne];
function hueOf(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
  return ((Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI + 360) % 360;
}
it('nobody takes the mark for that of a sibling', () => {
  for (const other of SIBLINGS) {
    const apart = Math.abs(hueOf(COLORS.toneTwo) - hueOf(other));
    expect(Math.min(apart, 360 - apart), other).toBeGreaterThan(30);
  }
});

it('the raster files exist', () => {
  for (const file of ['brand/og-card.png', 'app/apple-icon.png']) expect(existsSync(file)).toBe(true);
});

it('the mark in the panel takes its colours from the theme', () => {
  expect(readFileSync('modules/shell/ui/Brand.tsx', 'utf8')).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  expect(readFileSync('app/globals.css', 'utf8')).toContain(`--brand-new: ${COLORS.toneTwo}`);
});
