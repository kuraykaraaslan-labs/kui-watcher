import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { DeployerAnswer } from '../deployer.types';

/** A kui-deployer that says which domains it serves and what it is deploying. */
@Entity({ name: 'deployer' })
export class Deployer {
  @PrimaryGeneratedColumn('uuid')
  deployerId: string;

  @Column({ type: 'varchar', unique: true })
  name: string;

  @Column({ type: 'varchar' })
  url: string;

  /** Encrypted. */
  @Column({ type: 'varchar' })
  token: string;

  @Column({ type: 'timestamptz', nullable: true })
  askedAt: Date | null;

  /** Of the last answer that could be read, which is kept in `answer`. */
  @Column({ type: 'timestamptz', nullable: true })
  seenAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  answer: DeployerAnswer | null;

  @Column({ type: 'varchar', nullable: true })
  problem: string | null;

  /** Domains that need no watch. */
  @Column({ type: 'varchar', array: true, default: () => `'{}'` })
  hidden: string[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
