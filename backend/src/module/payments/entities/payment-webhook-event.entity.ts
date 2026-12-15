import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm';
import { PaymentProvider } from '../enums/payment-provider.enum';
import { PaymentWebhookEventStatus } from '../enums/payment-webhook-event-status.enum';
import type { SanitizedWompiWebhookPayload } from '../wompi/webhook/wompi-webhook-payload-sanitizer.util';

@Entity({ name: 'payment_webhook_events' })
@Index(
  'UQ_payment_webhook_events_provider_dedup_key',
  ['provider', 'deduplicationKey'],
  { unique: true },
)
@Index('IDX_payment_webhook_events_transaction_id', ['transactionId'])
@Index('IDX_payment_webhook_events_merchant_reference', ['merchantReference'])
@Index('IDX_payment_webhook_events_order_id', ['orderId'])
@Index('IDX_payment_webhook_events_payment_id', ['paymentId'])
@Index('IDX_payment_webhook_events_correlation_id', ['correlationId'])
@Index(
  'IDX_payment_webhook_events_poll_due',
  ['status', 'nextAttemptAt'],
  {
    where: '"status" IN (\'RECEIVED\', \'RETRYABLE\')',
  },
)
@Index('IDX_payment_webhook_events_stale_lease', ['leaseExpiresAt'], {
  where: '"status" = \'PROCESSING\'',
})
@Check(
  'CHK_payment_webhook_events_attempt_count_non_negative',
  '"attempt_count" >= 0',
)
@Check(
  'CHK_payment_webhook_events_dedup_key_non_blank',
  'char_length(btrim("deduplication_key")) > 0',
)
export class PaymentWebhookEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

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
    length: 128,
    name: 'deduplication_key',
    nullable: false,
  })
  deduplicationKey!: string;

  @Column({
    type: 'enum',
    enum: PaymentWebhookEventStatus,
    enumName: 'payment_webhook_events_status_enum',
    default: PaymentWebhookEventStatus.RECEIVED,
    name: 'status',
    nullable: false,
  })
  status!: PaymentWebhookEventStatus;

  /**
   * Payload minimizado mediante allowlist estricta; nunca almacena rawBody ni PII/PAN.
   */
  @Column({
    type: 'jsonb',
    name: 'sanitized_payload',
    nullable: false,
  })
  sanitizedPayload!: SanitizedWompiWebhookPayload;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'transaction_id',
    nullable: true,
  })
  transactionId?: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'merchant_reference',
    nullable: true,
  })
  merchantReference?: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'external_link_id',
    nullable: true,
  })
  externalLinkId?: string | null;

  @Column({
    type: 'uuid',
    name: 'order_id',
    nullable: true,
  })
  orderId?: string | null;

  @Column({
    type: 'uuid',
    name: 'payment_id',
    nullable: true,
  })
  paymentId?: string | null;

  @Column({
    type: 'uuid',
    name: 'payment_attempt_id',
    nullable: true,
  })
  paymentAttemptId?: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'correlation_id',
    nullable: true,
  })
  correlationId?: string | null;

  @Column({
    type: 'integer',
    default: 0,
    name: 'attempt_count',
    nullable: false,
  })
  attemptCount!: number;

  @Column({
    type: 'timestamp with time zone',
    default: () => 'NOW()',
    name: 'received_at',
    nullable: false,
  })
  receivedAt!: Date;

  @Column({
    type: 'timestamp with time zone',
    default: () => 'NOW()',
    name: 'next_attempt_at',
    nullable: false,
  })
  nextAttemptAt!: Date;

  @Column({
    type: 'varchar',
    length: 120,
    name: 'lease_owner',
    nullable: true,
  })
  leaseOwner?: string | null;

  @Column({
    type: 'timestamp with time zone',
    name: 'lease_expires_at',
    nullable: true,
  })
  leaseExpiresAt?: Date | null;

  @Column({
    type: 'timestamp with time zone',
    name: 'processed_at',
    nullable: true,
  })
  processedAt?: Date | null;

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
