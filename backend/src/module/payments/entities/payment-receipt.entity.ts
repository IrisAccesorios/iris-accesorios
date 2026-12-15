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
import { Order } from '../../orders/entities/order.entity';
import { Payment } from './payment.entity';
import { PaymentAttempt } from './payment-attempt.entity';
import { PaymentProvider } from '../enums/payment-provider.enum';
import { PaymentReceiptStatus } from '../enums/payment-receipt-status.enum';

@Entity({ name: 'payment_receipts' })
@Index(
  'UQ_payment_receipts_provider_transaction',
  ['provider', 'transactionId'],
  { unique: true },
)
@Index('IDX_payment_receipts_payment_id', ['paymentId'])
@Index('IDX_payment_receipts_order_id', ['orderId'])
@Index(
  'IDX_payment_receipts_pending_recovery',
  ['status', 'nextAttemptAt'],
  {
    where: '"status" IN (\'PENDING\', \'FAILED\')',
  },
)
@Check('CHK_payment_receipts_amount_positive', '"amount" > 0')
@Check('CHK_payment_receipts_currency_usd', '"currency" = \'USD\'')
@Check(
  'CHK_payment_receipts_transaction_id_non_blank',
  'char_length(btrim("transaction_id")) > 0',
)
@Check(
  'CHK_payment_receipts_attempt_count_non_negative',
  '"attempt_count" >= 0',
)
@Check(
  'CHK_payment_receipts_file_size_range',
  '"file_size" IS NULL OR ("file_size" > 0 AND "file_size" <= 15728640)',
)
@Check(
  'CHK_payment_receipts_ready_requires_file',
  '"status" <> \'READY\' OR ("storage_key" IS NOT NULL AND "mime_type" IS NOT NULL AND "file_size" IS NOT NULL AND "file_size" > 0 AND "sha256" IS NOT NULL AND "stored_at" IS NOT NULL)',
)
export class PaymentReceipt {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'payment_id', nullable: false })
  paymentId!: string;

  @ManyToOne(() => Payment, {
    onDelete: 'RESTRICT',
    nullable: false,
  })
  @JoinColumn({ name: 'payment_id' })
  payment!: Payment;

  @Column({ type: 'uuid', name: 'order_id', nullable: false })
  orderId!: string;

  @ManyToOne(() => Order, {
    onDelete: 'RESTRICT',
    nullable: false,
  })
  @JoinColumn({ name: 'order_id' })
  order!: Order;

  @Column({ type: 'uuid', name: 'payment_attempt_id', nullable: true })
  paymentAttemptId?: string | null;

  @ManyToOne(() => PaymentAttempt, {
    onDelete: 'RESTRICT',
    nullable: true,
  })
  @JoinColumn({ name: 'payment_attempt_id' })
  paymentAttempt?: PaymentAttempt | null;

  @Column({
    type: 'enum',
    enum: PaymentProvider,
    enumName: 'payment_provider_enum',
    default: PaymentProvider.WOMPI,
    name: 'provider',
    nullable: false,
  })
  provider!: PaymentProvider;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'transaction_id',
    nullable: false,
  })
  transactionId!: string;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'amount',
    nullable: false,
    transformer: {
      to: (value: number | string | null) => value,
      from: (value: string | null) =>
        value === null || value === undefined
          ? null
          : String(Number(value).toFixed(2)),
    },
  })
  amount!: string;

  @Column({
    type: 'varchar',
    length: 10,
    default: 'USD',
    name: 'currency',
    nullable: false,
  })
  currency!: string;

  @Column({
    type: 'varchar',
    length: 120,
    name: 'authorization_code',
    nullable: true,
  })
  authorizationCode?: string | null;

  /**
   * Fecha/hora bancaria de emisión reportada por Wompi.
   */
  @Column({
    type: 'timestamp with time zone',
    name: 'issued_at',
    nullable: true,
  })
  issuedAt?: Date | null;

  /**
   * Fecha/hora en que el binario original se guardó en S3 privado.
   */
  @Column({
    type: 'timestamp with time zone',
    name: 'stored_at',
    nullable: true,
  })
  storedAt?: Date | null;

  @Column({
    type: 'enum',
    enum: PaymentReceiptStatus,
    enumName: 'payment_receipts_status_enum',
    default: PaymentReceiptStatus.PENDING,
    name: 'status',
    nullable: false,
  })
  status!: PaymentReceiptStatus;

  /**
   * Clave interna privada en Neon S3 (p. ej. private/wompi-receipts/<env>/<tx>.ext).
   * Prohibido persistir URLs o URLs firmadas.
   */
  @Column({
    type: 'varchar',
    length: 512,
    name: 'storage_key',
    nullable: true,
  })
  storageKey?: string | null;

  @Column({
    type: 'varchar',
    length: 120,
    name: 'mime_type',
    nullable: true,
  })
  mimeType?: string | null;

  @Column({
    type: 'integer',
    name: 'file_size',
    nullable: true,
  })
  fileSize?: number | null;

  @Column({
    type: 'varchar',
    length: 64,
    name: 'sha256',
    nullable: true,
  })
  sha256?: string | null;

  @Column({
    type: 'integer',
    default: 0,
    name: 'attempt_count',
    nullable: false,
  })
  attemptCount!: number;

  @Column({
    type: 'timestamp with time zone',
    name: 'next_attempt_at',
    nullable: true,
  })
  nextAttemptAt?: Date | null;

  @Column({
    type: 'varchar',
    length: 500,
    name: 'last_error',
    nullable: true,
  })
  lastError?: string | null;

  @CreateDateColumn({ type: 'timestamp with time zone', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamp with time zone', name: 'updated_at' })
  updatedAt!: Date;
}
