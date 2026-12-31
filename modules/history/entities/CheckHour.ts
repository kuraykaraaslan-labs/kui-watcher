import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Watch } from '@/modules/watch/entities/Watch';

/** Response times of one hour (UTC), made from the checks before they go away. Kept for 90 days. */
@Entity({ name: 'check_hour' })
export class CheckHour {
  @PrimaryColumn({ type: 'uuid' })
  watchId: string;

  @ManyToOne(() => Watch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'watchId' })
  watch: Watch;

  @PrimaryColumn({ type: 'timestamptz' })
  startsAt: Date;

  @Column({ type: 'int' })
  checks: number;

  @Column({ type: 'int' })
  failures: number;

  @Column({ type: 'int', nullable: true })
  medianMs: number | null;

  @Column({ type: 'int', nullable: true })
  p95Ms: number | null;
}
