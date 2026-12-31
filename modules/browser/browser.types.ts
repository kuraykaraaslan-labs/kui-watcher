import { z } from 'zod';
import { ReadOrderSchema } from '@/modules/fetcher/fetcher.types';

/** For one page, with the start of the browser. */
export const PAGE_SECONDS = 60;
/** They wait for each other: there is one browser at a time. */
export const MOST_WAITING = 10;

/** Of the picture in the panel: 1280 x 800 on the page. */
export const PICTURE_WIDTH = 960;
export const PICTURE_HEIGHT = 600;

export const BrowserSettingsSchema = z.object({
  /** CSS selectors: read only when this is there; click this first, for example the button of a cookie notice. */
  waitFor: z.string(),
  clickAway: z.string(),
  /** This part is also compared as a picture; so many percent of it may differ. */
  region: z.string(),
  tolerance: z.number(),
});
export type BrowserSettings = z.infer<typeof BrowserSettingsSchema>;

/** What the worker asks for. The answer is the one of the fetcher. */
export const BrowserOrderSchema = z.object({
  url: z.string().max(4_000),
  read: ReadOrderSchema,
  waitFor: z.string().max(500).default(''),
  clickAway: z.string().max(500).default(''),
  region: z.string().max(500).default(''),
  /** Only a picture of what a visitor sees first, with all images, as WebP. */
  look: z.boolean().default(false),
});
export type BrowserOrder = z.input<typeof BrowserOrderSchema>;
