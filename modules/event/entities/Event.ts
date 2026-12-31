import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Host } from '@/modules/host/entities/Host';
import type { EventKind } from '../event.types';

/** A login, a restart: it happened once. Kept for a year. */
@Entity({ name: 'event' })
@Unique(['hostId', 'eventKey'])
@Index(['at'])
export class Event {
  @PrimaryGeneratedColumn('uuid')
  eventId: string;

  @Column({ type: 'uuid' })
  hostId: string;

  @ManyToOne(() => Host, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hostId' })
  host: Host;

  /** Its name on the server, so that one that is told twice is still one. */
  @Column({ type: 'varchar' })
  eventKey: string;

  @Column({ type: 'timestamptz' })
  at: Date;

  @Column({ type: 'varchar' })
  kind: EventKind;

  /** Holds text of another machine. */
  @Column({ type: 'varchar' })
  text: string;

  @Column({ type: 'boolean', default: false })
  isNew: boolean;
}
