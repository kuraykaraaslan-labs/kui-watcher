import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import type { Deployment } from '../deployer.types';
import { Deployer } from './Deployer';

/** A deployment that a kui-deployer told of. It forgets them after a while; the time line does not. Kept for a year. */
@Entity({ name: 'deployment' })
@Unique(['deployerId', 'project', 'number'])
@Index(['startedAt'])
export class Deployed {
  @PrimaryGeneratedColumn('uuid')
  deploymentId: string;

  @Column({ type: 'uuid' })
  deployerId: string;

  @ManyToOne(() => Deployer, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'deployerId' })
  deployer: Deployer;

  @Column({ type: 'varchar' })
  project: string;

  @Column({ type: 'int' })
  number: number;

  @Column({ type: 'varchar' })
  status: Deployment['status'];

  @Column({ type: 'varchar', nullable: true })
  commit: string | null;

  /** Text of another program. */
  @Column({ type: 'varchar', nullable: true })
  message: string | null;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;
}
