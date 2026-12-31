import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { ProcessName } from '../process.types';

/** When each process last showed that it works. */
@Entity({ name: 'process_heartbeat' })
export class ProcessHeartbeat {
  @PrimaryColumn({ type: 'varchar' })
  name: ProcessName;

  @Column({ type: 'timestamptz' })
  seenAt: Date;
}
