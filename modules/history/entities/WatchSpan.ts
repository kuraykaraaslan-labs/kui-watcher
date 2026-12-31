import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Watch } from '@/modules/watch/entities/Watch';
import type { SpanKind } from '../history.types';

/** From when to when a watch was up, down or not measured. A few rows a year, so they stay for ever. */
@Entity({ name: 'watch_span' })
@Index(['watchId', 'since'])
export class WatchSpan {
  @PrimaryGeneratedColumn('uuid')
  watchSpanId: string;

  @Column({ type: 'uuid' })
  watchId: string;

  @ManyToOne(() => Watch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'watchId' })
  watch: Watch;

  @Column({ type: 'varchar' })
  kind: SpanKind;

  @Column({ type: 'timestamptz' })
  since: Date;

  @Column({ type: 'timestamptz', nullable: true })
  until: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  plannedUntil: Date | null;
}
