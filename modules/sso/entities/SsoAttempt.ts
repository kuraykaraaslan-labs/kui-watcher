import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import type { SsoAttempt as SsoAttemptData } from '../sso.types';

/** Somebody who was sent to the other site and has not come back yet. Found by the hash of what their browser keeps. */
@Entity({ name: 'sso_attempt' })
export class SsoAttempt {
  @PrimaryColumn({ type: 'varchar' })
  idHash: string;

  @Column({ type: 'jsonb' })
  data: SsoAttemptData;

  @Index()
  @Column({ type: 'timestamptz' })
  expiresAt: Date;
}
