import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** A role name that the other site gives people. Only accepted ones open the panel; an unknown one is added here, not accepted. */
@Entity({ name: 'sso_role' })
export class SsoRole {
  @PrimaryColumn({ type: 'varchar' })
  name: string;

  @Column({ type: 'boolean', default: false })
  isAccepted: boolean;

  /** When someone with it last tried to sign in. */
  @Column({ type: 'timestamptz', nullable: true })
  lastSeenAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
