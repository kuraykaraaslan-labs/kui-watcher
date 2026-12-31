import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Watch } from '@/modules/watch/entities/Watch';
import type { CheckReason, CheckResult } from '@/modules/watch/watch.types';
import { Place } from './Place';

/** One look from another place: asked for, taken and answered. */
@Entity({ name: 'place_check' })
@Index(['watchId', 'placeId', 'askedAt'])
export class PlaceCheck {
  @PrimaryGeneratedColumn('uuid')
  placeCheckId: string;

  @Column({ type: 'uuid' })
  placeId: string;

  @ManyToOne(() => Place, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'placeId' })
  place: Place;

  @Column({ type: 'uuid' })
  watchId: string;

  @ManyToOne(() => Watch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'watchId' })
  watch: Watch;

  @Index()
  @Column({ type: 'timestamptz' })
  askedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  takenAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  answeredAt: Date | null;

  /** Null until it is answered. NOT_MEASURED: the place had no network. */
  @Column({ type: 'varchar', nullable: true })
  checkResult: CheckResult | null;

  @Column({ type: 'varchar', nullable: true })
  reason: CheckReason | null;

  @Column({ type: 'varchar', nullable: true })
  detail: string | null;

  @Column({ type: 'int', nullable: true })
  totalMs: number | null;
}
