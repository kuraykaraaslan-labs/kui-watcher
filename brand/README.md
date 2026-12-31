# kui-watcher: brand

The mark is generated, not drawn. [`geometry.mjs`](geometry.mjs) is the single source of truth,
[`render.mjs`](render.mjs) draws the files from it and [`build.mjs`](build.mjs) writes them:

```
npm run brand:build
```

Never edit a generated file by hand: the next run overwrites it. `brand.test.ts` fails when a committed SVG no longer
matches the geometry.

## Construction

A "K" whose stem forks into two arms at **exactly 45 degrees**. Every `kui-*` product shares it, and
`Brand_Positioning_Rules/logo-system.md` fixes it: 64-unit grid, stroke 7, round caps, rounded tile with radius 14.
Nothing in that list may differ between products, so that someone who knows two of the marks recognises the third.

## Palette

| Role | Value | Why |
|---|---|---|
| first tone | `#3b82f6`, on dark surfaces `#60a5fa` | the family's blue |
| second tone | `#84cc16` | **the change**: the text marker, for what is new since the last look. Lime lies in the widest gap of the family, between kui-viewer's amber and kui-player's green |
| tile | `#0f172a`, on dark surfaces `#020617` | the family's dark ground |

In the panel these are the tokens `--brand`, `--brand-new` and `--brand-tile`. Use the lime for what is new
and for nothing else. Everything else in the panel uses kui-react's tokens.

## Name

- In text: **kui-watcher**, lower case, with the hyphen. In the wordmark: "kui watcher", like its siblings.
- Line: **Is it up, and what is new?**

## Files

| File | For |
|---|---|
| [`mark.svg`](mark.svg) | avatar, app icon |
| [`wordmark.svg`](wordmark.svg) | light surfaces |
| [`wordmark-inverse.svg`](wordmark-inverse.svg) | dark surfaces |
| [`og-card.svg`](og-card.svg), [`og-card.png`](og-card.png) | social card, 1200×630; the PNG is for GitHub's social preview |
| `../app/icon.svg`, `../app/apple-icon.png` | the panel's icon in a browser tab and on a phone |

Keep half the mark's height free on every side. Below 16 px use the mark without the wordmark. No other colours, no
gradient, no shadow, no turning.
