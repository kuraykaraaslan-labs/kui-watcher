import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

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

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
