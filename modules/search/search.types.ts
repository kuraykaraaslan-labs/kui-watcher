import { z } from 'zod';

export const SearchDTO = z.object({ q: z.string().trim().min(2, 'Enter at least two letters').max(100) });
/** `text` may hold words of strangers. */
export type SearchRow = { id: string; group: string; title: string; text: string; href: string; at: string | null };
