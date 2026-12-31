import {
  Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';
import { User } from '@/modules/user/entities/User';
import type { SessionStatus } from '../user_session.types';

/** One signed-in browser. Tokens are stored as SHA-256 hashes only. */
@Entity({ name: 'user_session' })
export class UserSession {
  @PrimaryGeneratedColumn('uuid')
  userSessionId: string;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'varchar', unique: true })
  accessToken: string;

  @Column({ type: 'varchar', unique: true })
  refreshToken: string;

  /** The refresh token before the last rotation: seeing it again means two tabs, or a stolen cookie. */
  @Index()
  @Column({ type: 'varchar', nullable: true })
  previousRefreshToken: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  rotatedAt: Date | null;

  /** The session at the other site that this one came from. When that one ends, this one does. */
  @Index()
  @Column({ type: 'varchar', nullable: true })
  ssoSessionId: string | null;

  /** The roles this person had there at the sign-in. */
  @Column({ type: 'varchar', array: true, nullable: true })
  ssoRoles: string[] | null;

  @Column({ type: 'varchar', default: 'ACTIVE' })
  sessionStatus: SessionStatus;

  /** When the refresh token ends. */
  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
