import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Watch } from '@/modules/watch/entities/Watch';

/** The course of a value: one row each time that it is another one. */
@Entity({ name: 'watch_value' })
export class WatchValue {
  @PrimaryColumn({ type: 'uuid' })
  watchId: string;

  @PrimaryColumn({ type: 'timestamptz' })
  at: Date;

  @ManyToOne(() => Watch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'watchId' })
  watch: Watch;

  @Column({ type: 'double precision' })
  value: number;
}
