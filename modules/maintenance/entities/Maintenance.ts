import { Check as Constraint, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** A time in which nobody is woken up: once, or repeated by cron times. */
@Entity({ name: 'maintenance' })
@Constraint('CHK_maintenance_when', `("startsAt" IS NOT NULL AND "endsAt" > "startsAt") <> ("schedule" IS NOT NULL AND "minutes" > 0 AND "timeZone" IS NOT NULL)`)
export class Maintenance {
  @PrimaryGeneratedColumn('uuid')
  maintenanceId: string;

  @Column({ type: 'varchar' })
  name: string;

  /** Only sites with one of these; empty: all. */
  @Column({ type: 'varchar', array: true, default: () => `'{}'` })
  tags: string[];

  @Column({ type: 'timestamptz', nullable: true })
  startsAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  endsAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  schedule: string | null;

  @Column({ type: 'varchar', nullable: true })
  timeZone: string | null;

  @Column({ type: 'int', nullable: true })
  minutes: number | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
