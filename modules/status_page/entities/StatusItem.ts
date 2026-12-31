import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from 'typeorm';
import { Watch } from '@/modules/watch/entities/Watch';
import { StatusPage } from './StatusPage';

/** A watch on a public page, under the name that was chosen for it there. */
@Entity({ name: 'status_item' })
export class StatusItem {
  @PrimaryColumn({ type: 'uuid' })
  statusPageId: string;

  @ManyToOne(() => StatusPage, ({ items }) => items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'statusPageId' })
  page: Relation<StatusPage>;

  @PrimaryColumn({ type: 'uuid' })
  watchId: string;

  @ManyToOne(() => Watch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'watchId' })
  watch: Watch;

  @Column({ type: 'varchar' })
  label: string;

  @Column({ type: 'int' })
  position: number;
}
