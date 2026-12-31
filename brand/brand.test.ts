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

it('the raster files exist', () => {
  for (const file of ['brand/og-card.png', 'app/apple-icon.png']) expect(existsSync(file)).toBe(true);
});

it('the mark in the panel takes its colours from the theme', () => {
  expect(readFileSync('modules/shell/ui/Brand.tsx', 'utf8')).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  expect(readFileSync('app/globals.css', 'utf8')).toContain(`--brand-new: ${COLORS.toneTwo}`);
});
