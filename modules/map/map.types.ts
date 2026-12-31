import type { CheckReason, WatchKind, WatchState } from '@/modules/watch/watch.types';

export type Standing = { watchKind: WatchKind; watchState: WatchState; isPaused: boolean; isMeasured: boolean; lastReason: CheckReason | null };
/** `watchId`: null if nobody watches it. `problem`: what the agent says about it then. */
export type MapPart = { name: string; watchId: string | null; standing: Standing | null; problem: string | null };
export const PART_GROUPS = { web: 'Web servers', containers: 'Containers', databases: 'Databases', backups: 'Backups', services: 'Services' } as const;
export type PartGroup = keyof typeof PART_GROUPS;
export type MapSite = {
  siteId: string; name: string; standing: Standing | null; watchId: string;
  /** How its place is known. */
  placedBy: 'HAND' | 'ADDRESS' | null; address: string | null; project: string | null;
  names: { host: string; certificateEndsAt: string | null; registrationEndsAt: string | null }[];
  dependsOn: string[];
};
export type MapHost = { hostId: string; name: string; system: string | null; seenAt: string | null; watchId: string | null; standing: Standing | null; parts: Record<PartGroup, MapPart[]>; sites: MapSite[] };
export type MapView = { hosts: MapHost[]; elsewhere: MapSite[] };
