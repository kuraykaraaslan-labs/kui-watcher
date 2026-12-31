import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Watch } from '@/modules/watch/entities/Watch';
import { PageSnapshot } from './PageSnapshot';

/** One change that the rule of the watch cares for. */
@Entity({ name: 'page_change' })
@Index(['watchId', 'foundAt'])
export class PageChange {
  @PrimaryColumn({ type: 'uuid' })
  changeId: string;

  @Column({ type: 'uuid' })
  watchId: string;

  @ManyToOne(() => Watch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'watchId' })
  watch: Watch;

  @Index()
  @Column({ type: 'timestamptz' })
  foundAt: Date;

  /** Null when that text is not kept any more. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  beforeId: string | null;

  @ManyToOne(() => PageSnapshot, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'beforeId' })
  before: PageSnapshot | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  afterId: string | null;

  @ManyToOne(() => PageSnapshot, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'afterId' })
  after: PageSnapshot | null;

  @Column({ type: 'int' })
  addedWords: number;

  @Column({ type: 'int' })
  removedWords: number;

  /** The beginning of what is new, and of what went. */
  @Column({ type: 'varchar' })
  addedText: string;

  @Column({ type: 'varchar' })
  removedText: string;

  /** Of the exact kinds: what happened, in a few words. */
  @Column({ type: 'varchar', nullable: true })
  summary: string | null;

  @Column({ type: 'boolean', default: false })
  isRead: boolean;

  /** Kept by the owner: it is not tidied away. */
  @Column({ type: 'boolean', default: false })
  isKept: boolean;

  /** Null: it waits for the collected message. */
  @Column({ type: 'timestamptz', nullable: true })
  toldAt: Date | null;
}
