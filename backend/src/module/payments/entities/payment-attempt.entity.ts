import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm';
import { Payment } from './payment.entity';
import { PaymentProvider } from '../enums/payment-provider.enum';
import { PaymentAttemptStatus } from '../enums/payment-attempt-status.enum';
import { PaymentAttemptEnvironment } from '../enums/payment-attempt-environment.enum';

@Entity({ name: 'payment_attempts' })
@Index('UQ_payment_attempts_merchant_reference', ['merchantReference'], {
  unique: true,
})
@Index(
  'UQ_payment_attempts_payment_attempt_number',
  ['paymentId', 'attemptNumber'],
  { unique: true },
)
@Index(
  'UQ_payment_attempts_provider_env_external_link',
  ['provider', 'environment', 'externalLinkId'],
  {
    unique: true,
    where: '"external_link_id" IS NOT NULL',
  },
)
@Index(
  'UQ_payment_attempts_provider_transaction',
  ['provider', 'transactionId'],
  {
    unique: true,
    where: '"transaction_id" IS NOT NULL',
  },
)
@Index('UQ_payment_attempts_single_chargeable_per_payment', ['paymentId'], {
  unique: true,
  where: '"status" IN (\'CREATING\', \'ACTIVE\', \'UNKNOWN\')',
})
@Index('IDX_payment_attempts_status_expires_at', ['status', 'expiresAt'])
@Index(
  'IDX_payment_attempts_status_next_reconcile',
  ['status', 'nextReconcileAt'],
  {
    where: '"status" IN (\'CREATING\', \'ACTIVE\', \'UNKNOWN\')',
  },
)
@Check('CHK_payment_attempts_attempt_number_positive', '"attempt_number" >= 1')
@Check(
  'CHK_payment_attempts_reconcile_attempts_non_negative',
  '"reconcile_attempts" >= 0',
)
@Check(
  'CHK_payment_attempts_transaction_id_non_blank',
  '"transaction_id" IS NULL OR char_length(btrim("transaction_id")) > 0',
)
@Check(
  'CHK_payment_attempts_external_link_id_non_blank',
  '"external_link_id" IS NULL OR char_length(btrim("external_link_id")) > 0',
)
export class PaymentAttempt {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'payment_id', nullable: false })
  paymentId!: string;

  @ManyToOne(() => Payment, (payment) => payment.attempts, {
    onDelete: 'RESTRICT',
    nullable: false,
  })
  @JoinColumn({ name: 'payment_id' })
  payment!: Payment;

  @Column({
    type: 'enum',
    enum: PaymentProvider,
    enumName: 'payment_provider_enum',
    default: PaymentProvider.WOMPI,
    name: 'provider',
    nullable: false,
  })
  provider!: PaymentProvider;

  @Column({ type: 'int', name: 'attempt_number', nullable: false })
  attemptNumber!: number;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'merchant_reference',
    nullable: false,
  })
  merchantReference!: string;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'external_link_id',
    nullable: true,
  })
  externalLinkId?: string | null;

  @Column({
    type: 'varchar',
    length: 1000,
    name: 'payment_url',
    nullable: true,
  })
  paymentUrl?: string | null;

  @Column({
    type: 'timestamp with time zone',
    name: 'expires_at',
    nullable: false,
  })
  expiresAt!: Date;

  @Column({
    type: 'enum',
    enum: PaymentAttemptEnvironment,
    enumName: 'payment_attempt_environment_enum',
    name: 'environment',
    nullable: false,
  })
  environment!: PaymentAttemptEnvironment;

  @Column({
    type: 'enum',
    enum: PaymentAttemptStatus,
    enumName: 'payment_attempt_status_enum',
    default: PaymentAttemptStatus.CREATING,
    name: 'status',
    nullable: false,
  })
  status!: PaymentAttemptStatus;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'transaction_id',
    nullable: true,
  })
  transactionId?: string | null;

  @Column({
    type: 'varchar',
    length: 120,
    name: 'authorization_code',
    nullable: true,
  })
  authorizationCode?: string | null;

  @Column({
    type: 'timestamp with time zone',
    name: 'confirmed_at',
    nullable: true,
  })
  confirmedAt?: Date | null;

  @Column({
    type: 'timestamp with time zone',
    name: 'next_reconcile_at',
    nullable: true,
  })
  nextReconcileAt?: Date | null;

  @Column({
    type: 'int',
    name: 'reconcile_attempts',
    default: 0,
    nullable: false,
  })
  reconcileAttempts!: number;

  @Column({
    type: 'varchar',
    length: 500,
    name: 'failure_reason',
    nullable: true,
  })
  failureReason?: string | null;

  @CreateDateColumn({ type: 'timestamp with time zone', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamp with time zone', name: 'updated_at' })
  updatedAt!: Date;
}
