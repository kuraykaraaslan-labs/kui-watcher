import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { Lines } from '../host.types';
import { Host } from './Host';

/** What was agreed to, with all earlier versions; the newest counts. */
@Entity({ name: 'agreed_state' })
@Index(['hostId', 'topic', 'agreedAt'])
export class AgreedState {
  @PrimaryGeneratedColumn('uuid')
  agreedStateId: string;

  @Column({ type: 'uuid' })
  hostId: string;

  @ManyToOne(() => Host, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hostId' })
  host: Host;

  @Column({ type: 'varchar' })
  topic: string;

  @Column({ type: 'jsonb' })
  lines: Lines;

  @Column({ type: 'timestamptz' })
  agreedAt: Date;

  /** The name of who agreed. Null: it was found like this and nobody has looked at it yet. */
  @Column({ type: 'varchar', nullable: true })
  agreedBy: string | null;

  @Column({ type: 'varchar', default: '' })
  note: string;
}
