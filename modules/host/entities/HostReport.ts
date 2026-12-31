import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Host } from './Host';

/** The values of one minute. Kept for 14 days. */
@Entity({ name: 'host_report' })
export class HostReport {
  @PrimaryColumn({ type: 'uuid' })
  hostId: string;

  @ManyToOne(() => Host, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hostId' })
  host: Host;

  @Index()
  @PrimaryColumn({ type: 'timestamptz' })
  at: Date;

  @Column({ type: 'jsonb' })
  values: Record<string, number>;
}
