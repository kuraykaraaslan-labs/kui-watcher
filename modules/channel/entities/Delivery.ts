import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Incident } from '@/modules/incident/entities/Incident';
import type { DeliveryKind, DeliveryStatus } from '../channel.types';
import { Channel } from './Channel';

/** One message on its way to one channel. */
@Entity({ name: 'delivery' })
export class Delivery {
  @PrimaryGeneratedColumn('uuid')
  deliveryId: string;

  /** The same for all channels that get the same message. */
  @Index()
  @Column({ type: 'uuid' })
  messageId: string;

  @Column({ type: 'uuid' })
  channelId: string;

  @ManyToOne(() => Channel, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'channelId' })
  channel: Channel;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  incidentId: string | null;

  @ManyToOne(() => Incident, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'incidentId' })
  incident: Incident | null;

  @Column({ type: 'varchar' })
  deliveryKind: DeliveryKind;

  @Column({ type: 'varchar' })
  subject: string;

  @Column({ type: 'varchar' })
  text: string;

  @Column({ type: 'jsonb' })
  data: Record<string, unknown>;

  /** It took over from a channel that did not work. */
  @Column({ type: 'boolean', default: false })
  isFallback: boolean;

  /** It had to wait because the channel had sent many. */
  @Column({ type: 'boolean', default: false })
  wasHeld: boolean;

  @Column({ type: 'varchar', default: 'WAITING' })
  deliveryStatus: DeliveryStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Index()
  @Column({ type: 'timestamptz' })
  nextAttemptAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  error: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
