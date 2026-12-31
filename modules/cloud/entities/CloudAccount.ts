import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { CloudProvider } from '../cloud.types';

/** An account at a provider whose firewalls are read. */
@Entity({ name: 'cloud_account' })
export class CloudAccount {
  @PrimaryGeneratedColumn('uuid')
  cloudAccountId: string;

  @Column({ type: 'varchar', unique: true })
  name: string;

  @Column({ type: 'varchar' })
  provider: CloudProvider;

  /** Encrypted. It may only read. */
  @Column({ type: 'varchar' })
  token: string;

  @Column({ type: 'timestamptz', nullable: true })
  askedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  seenAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  problem: string | null;

  /** Its servers that report here as well, by name. */
  @Column({ type: 'varchar', array: true, default: () => `'{}'` })
  found: string[];

  /** How many it has. */
  @Column({ type: 'int', default: 0 })
  machines: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
