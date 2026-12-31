/**
 * Writes every brand asset from the one geometry source (./geometry.mjs):
 *
 *   brand/mark.svg              the mark, for avatars
 *   brand/wordmark.svg          lockup for light surfaces
 *   brand/wordmark-inverse.svg  lockup for dark surfaces
 *   brand/og-card.svg, .png     1200x630 social card; GitHub accepts only the PNG
 *   app/icon.svg                the panel's favicon
 *   app/apple-icon.png          the icon on a phone's home screen; square, because iOS rounds it itself
 *
 * They are committed, so run this only after a change of the mark:
 *
 *   npm run brand:build
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { SVG_FILES, markSvg, ogCardSvg } from "./render.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const files = {
  ...SVG_FILES,
  "brand/og-card.png": await sharp(Buffer.from(ogCardSvg())).png().toBuffer(),
  "app/apple-icon.png": await sharp(Buffer.from(markSvg({ radius: 0 })), { density: 1600 }).resize(180, 180).png().toBuffer(),
};
for (const [file, content] of Object.entries(files)) fs.writeFileSync(path.join(ROOT, file), content);

console.log(`Brand assets written: ${Object.keys(files).join(", ")}`);
