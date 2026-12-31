import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Something that costs money or ends: a server, a domain, a service. */
@Entity({ name: 'contract' })
export class Contract {
  @PrimaryGeneratedColumn('uuid')
  contractId: string;

  @Column({ type: 'varchar', unique: true })
  name: string;

  @Column({ type: 'varchar', default: '' })
  provider: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true })
  price: string | null;

  @Column({ type: 'varchar' })
  currency: string;

  /** For how many months the price is. Null: paid once. */
  @Column({ type: 'int', nullable: true })
  everyMonths: number | null;

  /** The day on which it ends, or is paid again. */
  @Column({ type: 'date', nullable: true })
  endsAt: string | null;

  /** By itself, if nobody does anything. */
  @Column({ type: 'boolean', default: true })
  isRenewed: boolean;

  @Column({ type: 'int' })
  remindDays: number;

  /** The end that somebody was reminded of. */
  @Column({ type: 'date', nullable: true })
  remindedFor: string | null;

  @Column({ type: 'varchar', default: '' })
  note: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
