import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { StatusItem } from './StatusItem';

/** A page that anybody may read. It shows what was chosen for it and nothing else. */
@Entity({ name: 'status_page' })
export class StatusPage {
  @PrimaryGeneratedColumn('uuid')
  statusPageId: string;

  /** The last part of its address. */
  @Column({ type: 'varchar', unique: true })
  slug: string;

  @Column({ type: 'varchar' })
  title: string;

  @Column({ type: 'boolean', default: false })
  isPublished: boolean;

  @Column({ type: 'boolean', default: false })
  showsAddresses: boolean;

  @Column({ type: 'boolean', default: false })
  showsCauses: boolean;

  @OneToMany(() => StatusItem, ({ page }) => page)
  items: Relation<StatusItem[]>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
