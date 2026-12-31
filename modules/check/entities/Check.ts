import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Watch } from '@/modules/watch/entities/Watch';
import type { CheckReason, CheckResult } from '@/modules/watch/watch.types';
import type { CheckEvidence } from '../check.types';

/** One run of a watch. In the database it has one partition per day, so that old days go away without work: see check.service. */
@Entity({ name: 'check' })
@Index(['watchId', 'startedAt'])
export class Check {
  @PrimaryColumn({ type: 'uuid' })
  checkId: string;

  @PrimaryColumn({ type: 'timestamptz' })
  startedAt: Date;

  /** When it should have been. For NOT_MEASURED the beginning of the gap. */
  @Column({ type: 'timestamptz' })
  plannedAt: Date;

  @Column({ type: 'uuid' })
  watchId: string;

  @ManyToOne(() => Watch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'watchId' })
  watch: Watch;

  @Column({ type: 'varchar' })
  checkResult: CheckResult;

  @Column({ type: 'int', nullable: true })
  nameMs: number | null;

  @Column({ type: 'int', nullable: true })
  connectMs: number | null;

  @Column({ type: 'int', nullable: true })
  tlsMs: number | null;

  @Column({ type: 'int', nullable: true })
  firstByteMs: number | null;

  @Column({ type: 'int', nullable: true })
  totalMs: number | null;

  @Column({ type: 'int', nullable: true })
  statusCode: number | null;

  @Column({ type: 'varchar', nullable: true })
  reason: CheckReason | null;

  @Column({ type: 'varchar', nullable: true })
  detail: string | null;

  /** Only at the first failure of a series. */
  @Column({ type: 'jsonb', nullable: true })
  evidence: CheckEvidence | null;
}
