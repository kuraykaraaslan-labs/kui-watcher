import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { Watch } from '@/modules/watch/entities/Watch';

/** How the page of a watch looked the last time. Only the newest one is kept; pictures of changes are in `page_snapshot`. */
@Entity({ name: 'watch_picture' })
export class Picture {
  @PrimaryColumn({ type: 'uuid' })
  watchId: string;

  @OneToOne(() => Watch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'watchId' })
  watch: Watch;

  /** The address it was taken of: after a change of it the picture shows another page. */
  @Column({ type: 'varchar' })
  url: string;

  /** WebP. Null: there was none so far. */
  @Column({ type: 'bytea', nullable: true, select: false })
  picture: Buffer | null;

  @Column({ type: 'timestamptz', nullable: true })
  takenAt: Date | null;

  @Column({ type: 'timestamptz' })
  triedAt: Date;

  @Column({ type: 'timestamptz' })
  dueAt: Date;

  /** Why the last try gave none. The picture before it stays. */
  @Column({ type: 'varchar', nullable: true })
  problem: string | null;
}
