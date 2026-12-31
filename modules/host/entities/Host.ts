import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { HostAbout, HostReportInput } from '../host.types';

/** A server of our own whose agent reports. */
@Entity({ name: 'host' })
export class Host {
  @PrimaryGeneratedColumn('uuid')
  hostId: string;

  @Column({ type: 'varchar', unique: true })
  name: string;

  /** The token itself is shown once and not kept. */
  @Index({ unique: true })
  @Column({ type: 'varchar' })
  tokenHash: string;

  /** When the last report came in, on our clock. */
  @Column({ type: 'timestamptz', nullable: true })
  seenAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  agent: string | null;

  /** Where the last report came from, as its own addresses may be hidden behind a router. */
  @Column({ type: 'varchar', nullable: true })
  address: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  upSince: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  about: HostAbout | null;

  /** The newest whole report. */
  @Column({ type: 'jsonb', nullable: true })
  latest: HostReportInput | null;

  /** What was watched once. If the owner deletes one of these, it does not come back by itself. */
  @Column({ type: 'varchar', array: true, default: () => `'{}'` })
  topics: string[];

  /** What to do when it is down. It goes out with the message. */
  @Column({ type: 'varchar', default: '' })
  steps: string;

  /** For the panel only. */
  @Column({ type: 'varchar', default: '' })
  notes: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
