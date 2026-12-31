import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** A program at another provider that looks at the same sites. */
@Entity({ name: 'place' })
export class Place {
  @PrimaryGeneratedColumn('uuid')
  placeId: string;

  @Column({ type: 'varchar', unique: true })
  name: string;

  /** The token itself is shown once and not kept. */
  @Index({ unique: true })
  @Column({ type: 'varchar' })
  tokenHash: string;

  @Column({ type: 'timestamptz', nullable: true })
  seenAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  version: string | null;

  @Column({ type: 'boolean', default: false })
  canTell: boolean;

  /** The owner knows that it is away. */
  @Column({ type: 'boolean', default: false })
  isToldAway: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
