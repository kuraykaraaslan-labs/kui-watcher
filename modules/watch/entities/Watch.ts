import { Check as Constraint, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { FactMemory, FactSettings } from '@/modules/fact/fact.types';
import { Host } from '@/modules/host/entities/Host';
import type { Health } from '@/modules/host/host.types';
import { Site } from '@/modules/site/entities/Site';
import type { PageMemory, PageSettings } from '@/modules/page/page.types';
import type { SourceSettings } from '@/modules/source/source.types';
import type { CheckReason, HttpSettings, Sample, WatchKind, WatchState } from '../watch.types';

/** One question about a site: what is wanted, when, and how it stands. */
@Entity({ name: 'watch' })
@Constraint('CHK_watch_rhythm', `("intervalSeconds" IS NULL) <> ("schedule" IS NULL)`)
export class Watch {
  @PrimaryGeneratedColumn('uuid')
  watchId: string;

  @Index()
  @Column({ type: 'uuid' })
  siteId: string;

  @ManyToOne(() => Site, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'siteId' })
  site: Site;

  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'varchar', default: 'HTTP' })
  watchKind: WatchKind;

  @Column({ type: 'varchar' })
  url: string;

  /** The host of the address: only one connection at a time goes to it. */
  @Column({ type: 'varchar' })
  host: string;

  @Column({ type: 'jsonb' })
  settings: HttpSettings;

  /** Only of PAGE: what is wanted of it, and what the looks before found. */
  @Column({ type: 'jsonb', nullable: true })
  page: PageSettings | null;

  /** Only of the kinds with exact answers: FEED, SITEMAP, VALUE, FILE, RELEASE. */
  @Column({ type: 'jsonb', nullable: true })
  source: SourceSettings | null;

  @Column({ type: 'jsonb', nullable: true })
  pageMemory: PageMemory | null;

  /** Only of the facts: CERTIFICATE, DOMAIN, DNS, TCP, HEARTBEAT. */
  @Column({ type: 'jsonb', nullable: true })
  fact: FactSettings | null;

  @Column({ type: 'jsonb', nullable: true })
  factMemory: FactMemory | null;

  /** Only of HOST. */
  @Column({ type: 'jsonb', nullable: true })
  health: Health | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  hostId: string | null;

  @ManyToOne(() => Host, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'hostId' })
  server: Host | null;

  /** A job is found by this when it calls; the address itself is encrypted beside it. */
  @Index({ unique: true })
  @Column({ type: 'varchar', nullable: true })
  beatHash: string | null;

  @Column({ type: 'varchar', nullable: true })
  beatSecret: string | null;

  /** When the certificate or the registration ends, and the last warning that was given for it, in days. */
  @Column({ type: 'timestamptz', nullable: true })
  endsAt: Date | null;

  @Column({ type: 'int', nullable: true })
  warnedDays: number | null;

  /** Names of the headers, to show; the values are encrypted in `headers`. */
  @Column({ type: 'varchar', array: true, default: () => `'{}'` })
  headerNames: string[];

  @Column({ type: 'varchar', nullable: true })
  headers: string | null;

  @Column({ type: 'jsonb', nullable: true })
  sample: Sample | null;

  @Column({ type: 'int', nullable: true })
  intervalSeconds: number | null;

  /** Cron with five fields, on the clock of `timeZone`. */
  @Column({ type: 'varchar', nullable: true })
  schedule: string | null;

  @Column({ type: 'varchar', nullable: true })
  timeZone: string | null;

  /** While that one is down, this one does not open an incident of its own. */
  @Column({ type: 'uuid', nullable: true })
  dependsOnId: string | null;

  @ManyToOne(() => Watch, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'dependsOnId' })
  dependsOn: Watch | null;

  /** Null: the channels whose tags fit. */
  @Column({ type: 'uuid', array: true, nullable: true })
  channelIds: string[] | null;

  /** Of the server that answered last. If one fails, the others there are looked at as well. */
  @Index()
  @Column({ type: 'varchar', nullable: true })
  serverAddress: string | null;

  @Column({ type: 'boolean', default: false })
  isPaused: boolean;

  /** The next regular time. */
  @Column({ type: 'timestamptz' })
  plannedAt: Date;

  /** When it is really due: the regular time, or sooner to look at a failure again. Null while it is paused. */
  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  nextCheckAt: Date | null;

  /** Of the check that runs now. Whoever comes back with another one is too late, and the result is thrown away. */
  @Column({ type: 'uuid', nullable: true })
  leaseId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  leaseUntil: Date | null;

  @Column({ type: 'varchar', default: 'NEW' })
  watchState: WatchState;

  /** For DOWN the time of the first failure. */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  stateSince: Date;

  @Column({ type: 'int', default: 0 })
  streak: number;

  @Column({ type: 'boolean', default: true })
  isMeasured: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  lastCheckAt: Date | null;

  @Column({ type: 'int', nullable: true })
  lastMs: number | null;

  @Column({ type: 'varchar', nullable: true })
  lastReason: CheckReason | null;

  @Column({ type: 'varchar', nullable: true })
  lastDetail: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
