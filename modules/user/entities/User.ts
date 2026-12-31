import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { UserRole, UserStatus } from '../user.types';

@Entity({ name: 'user' })
@Index('UQ_user_sso', ['ssoIssuer', 'ssoSubject'], { unique: true })
export class User {
  @PrimaryGeneratedColumn('uuid')
  userId: string;

  /** What the panel shows. The other site tells it at each sign-in. */
  @Column({ type: 'varchar' })
  name: string;

  /** Who this is at the other site: its address and its name for the person. Never the email, which can change hands. */
  @Column({ type: 'varchar', nullable: true })
  ssoIssuer: string | null;

  @Column({ type: 'varchar', nullable: true })
  ssoSubject: string | null;

  @Column({ type: 'varchar', default: 'USER' })
  userRole: UserRole;

  @Column({ type: 'varchar', default: 'ACTIVE' })
  userStatus: UserStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
