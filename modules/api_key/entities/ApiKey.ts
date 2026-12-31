import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from '@/modules/user/entities/User';
import type { ApiKeyScope } from '../api_key.types';

/** For programs that ask the API. It acts in the name of who made it, but reaches less. */
@Entity({ name: 'api_key' })
export class ApiKey {
  @PrimaryGeneratedColumn('uuid')
  apiKeyId: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'varchar', unique: true })
  name: string;

  /** The key itself is shown once and not kept. */
  @Index({ unique: true })
  @Column({ type: 'varchar' })
  keyHash: string;

  @Column({ type: 'varchar', default: 'READ' })
  scope: ApiKeyScope;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
