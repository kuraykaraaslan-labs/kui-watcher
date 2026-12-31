import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Watch } from '@/modules/watch/entities/Watch';

/** The text of a page at one time, before anything is ignored, so that new patterns also work on old texts. */
@Entity({ name: 'page_snapshot' })
@Index(['watchId', 'takenAt'])
export class PageSnapshot {
  @PrimaryColumn({ type: 'uuid' })
  snapshotId: string;

  @Column({ type: 'uuid' })
  watchId: string;

  @ManyToOne(() => Watch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'watchId' })
  watch: Watch;

  @Column({ type: 'timestamptz' })
  takenAt: Date;

  /** One line per line of the page, with gzip. */
  @Column({ type: 'bytea' })
  text: Buffer;

  /** How the page looked, as JPEG. Only if it was opened in a browser. */
  @Column({ type: 'bytea', nullable: true, select: false })
  shot: Buffer | null;
}
