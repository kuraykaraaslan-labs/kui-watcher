import type { Standing } from '@/modules/map/map.types';

/** `since`: from when it is like this; null if that is not known, and then it wakes no mail. */
export type Point = { key: string; title: string; detail: string; since: string | null; isNew: boolean; href: string };
export type Overview = { watches: number; servers: number; attention: Point[]; news: Point[] };
/** Names and states only: anybody who passes by may read it. */
export type WallTile = { name: string; isServer: boolean; standing: Standing };
export type Wall = { at: string; tiles: WallTile[]; open: { names: string[]; since: string }[]; attention: number };
