import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { OrderOutboxStatus } from '../enums/order-outbox-status.enum';

@Entity('order_outbox')
@Index('IDX_order_outbox_status_next_retry', ['status', 'nextRetryAt'])
export class OrderOutbox {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'varchar',
    length: 50,
    default: 'ORDER',
    name: 'aggregate_type',
  })
  aggregateType!: string;

  @Index()
  @Column({ type: 'varchar', length: 100, name: 'aggregate_id' })
  aggregateId!: string;

  @Index()
  @Column({ type: 'varchar', length: 100, name: 'event_type' })
  eventType!: string;

  @Column({ type: 'int', default: 1, name: 'payload_version' })
  payloadVersion!: number;

  @Column({ type: 'jsonb' })
  payload!: Record<string, any>;

  @Index()
  @Column({
    type: 'varchar',
    length: 100,
    name: 'correlation_id',
    nullable: true,
  })
  correlationId!: string | null;

  @Index()
  @Column({
    type: 'varchar',
    length: 30,
    default: OrderOutboxStatus.PENDING,
    name: 'status',
  })
  status!: OrderOutboxStatus;

  @Column({ type: 'int', default: 0, name: 'retry_count' })
  retryCount!: number;

  @Column({ type: 'int', default: 5, name: 'max_retries' })
  maxRetries!: number;

  @Column({
    type: 'timestamp with time zone',
    nullable: true,
    name: 'next_retry_at',
  })
  nextRetryAt?: Date | null;

  @Column({ type: 'text', nullable: true, name: 'error_message' })
  errorMessage?: string | null;

  @Column({
    type: 'timestamp with time zone',
    nullable: true,
    name: 'published_at',
  })
  publishedAt?: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}

