import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Host } from './Host';

/** The smallest, middle and largest value of an hour or a day. */
@Entity({ name: 'host_summary' })
export class HostSummary {
  @PrimaryColumn({ type: 'uuid' })
  hostId: string;

  @ManyToOne(() => Host, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hostId' })
  host: Host;

  @PrimaryColumn({ type: 'varchar' })
  unit: 'HOUR' | 'DAY';

  @PrimaryColumn({ type: 'timestamptz' })
  startsAt: Date;

  @Column({ type: 'jsonb' })
  values: Record<string, [number, number, number]>;
}
