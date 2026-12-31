import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Host } from '@/modules/host/entities/Host';

/** A name and tags. It holds the watches that belong together. */
@Entity({ name: 'site' })
export class Site {
  @PrimaryGeneratedColumn('uuid')
  siteId: string;

  @Index({ unique: true })
  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'varchar', array: true, default: () => `'{}'` })
  tags: string[];

  /** Where it runs, entered by hand. Null: found by its address, if that is one of our servers. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  hostId: string | null;

  @ManyToOne(() => Host, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'hostId' })
  server: Host | null;

  /** What to do when it is down. It goes out with the message. */
  @Column({ type: 'varchar', default: '' })
  steps: string;

  /** For the panel only. */
  @Column({ type: 'varchar', default: '' })
  notes: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
