import { Column, Entity, Index, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { Deployment } from '@/modules/deployer/deployer.types';
import { IncidentWatch } from './IncidentWatch';

/** From the first failure to the recovery of everything that failed together. */
@Entity({ name: 'incident' })
export class Incident {
  @PrimaryGeneratedColumn('uuid')
  incidentId: string;

  @Index()
  @Column({ type: 'timestamptz' })
  openedAt: Date;

  @Column({ type: 'timestamptz' })
  confirmedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  /** Not told before: a moment later, so that what fails together is in one message, or after the maintenance. */
  @Column({ type: 'timestamptz' })
  notifyAt: Date;

  /** Null at the end: nobody was told, because it was over before. */
  @Column({ type: 'timestamptz', nullable: true })
  announcedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  plannedUntil: Date | null;

  /** "I know": no more reminders. */
  @Column({ type: 'timestamptz', nullable: true })
  acknowledgedAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  acknowledgedBy: string | null;

  /** What was being deployed when it failed, or just before. */
  @Column({ type: 'jsonb', nullable: true })
  deployment: Deployment | null;

  @Column({ type: 'varchar', default: '' })
  note: string;

  @OneToMany(() => IncidentWatch, ({ incident }) => incident)
  watches: Relation<IncidentWatch[]>;
}
