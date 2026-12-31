import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { ChannelKind } from '../channel.types';

/** A way to tell somebody. */
@Entity({ name: 'channel' })
export class Channel {
  @PrimaryGeneratedColumn('uuid')
  channelId: string;

  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'varchar' })
  channelKind: ChannelKind;

  @Column({ type: 'varchar' })
  shown: string;

  /** Encrypted. */
  @Column({ type: 'varchar' })
  target: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** Many messages in a short time are collected: see channel.slowdown. */
  @Column({ type: 'boolean', default: true })
  isSlowed: boolean;

  /** Gets the summary of a month. Only mail. */
  @Column({ type: 'boolean', default: true })
  isMonthly: boolean;

  /** If one does not work, the next one by this number takes over. */
  @Column({ type: 'int', default: 1 })
  position: number;

  /** Only for sites with one of these; empty: for all. */
  @Column({ type: 'varchar', array: true, default: () => `'{}'` })
  tags: string[];

  @Column({ type: 'int', nullable: true })
  remindMinutes: number | null;

  /** "22:00", on the clock of `timeZone`. Only "down" is told in these hours. */
  @Column({ type: 'varchar', nullable: true })
  quietFrom: string | null;

  @Column({ type: 'varchar', nullable: true })
  quietTo: string | null;

  @Column({ type: 'varchar', default: 'UTC' })
  timeZone: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastSentAt: Date | null;

  /** Null after the next one that arrived. */
  @Column({ type: 'varchar', nullable: true })
  lastError: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastErrorAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
