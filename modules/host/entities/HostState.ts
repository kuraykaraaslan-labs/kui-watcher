import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import type { Scan } from '../host.outside';
import type { Lines } from '../host.types';
import { Host } from './Host';

/** How something that the owner agrees to is now: rules, ports, peers. */
@Entity({ name: 'host_state' })
export class HostState {
  @PrimaryColumn({ type: 'uuid' })
  hostId: string;

  @ManyToOne(() => Host, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hostId' })
  host: Host;

  @PrimaryColumn({ type: 'varchar' })
  topic: string;

  @Column({ type: 'varchar', default: '' })
  hash: string;

  @Column({ type: 'jsonb', default: {} })
  lines: Lines;

  /** When it was last seen like this. Null: not once. */
  @Column({ type: 'timestamptz', nullable: true })
  seenAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  changedAt: Date | null;

  /** Differences that somebody was told of while the incident is open. */
  @Column({ type: 'varchar', array: true, default: () => `'{}'` })
  told: string[];

  /** Only of OUTSIDE: how far the ports were tried. */
  @Column({ type: 'jsonb', nullable: true })
  scan: Scan | null;
}
