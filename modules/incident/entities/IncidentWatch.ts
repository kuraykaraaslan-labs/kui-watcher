import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { CheckReason } from '@/modules/watch/watch.types';
import { Watch } from '@/modules/watch/entities/Watch';
import { Incident } from './Incident';

/** What failed in an incident. The names are copied, because the history outlives the watch. */
@Entity({ name: 'incident_watch' })
export class IncidentWatch {
  @PrimaryGeneratedColumn('uuid')
  incidentWatchId: string;

  @Index()
  @Column({ type: 'uuid' })
  incidentId: string;

  @ManyToOne(() => Incident, ({ watches }) => watches, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'incidentId' })
  incident: Relation<Incident>;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  watchId: string | null;

  @ManyToOne(() => Watch, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'watchId' })
  watch: Watch | null;

  @Column({ type: 'varchar' })
  siteName: string;

  @Column({ type: 'varchar' })
  watchName: string;

  @Column({ type: 'varchar' })
  url: string;

  @Column({ type: 'timestamptz' })
  downSince: Date;

  @Column({ type: 'timestamptz', nullable: true })
  upSince: Date | null;

  @Column({ type: 'varchar', nullable: true })
  reason: CheckReason | null;

  @Column({ type: 'varchar', nullable: true })
  detail: string | null;
}
