import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Customer } from './customer.entity';

@Entity('customer_password_reset_challenges')
@Index('idx_customer_reset_customer_created', ['customerId', 'createdAt'])
@Index('idx_customer_reset_expiration', ['expiresAt'])
@Index('idx_customer_reset_customer_sent', ['customerId', 'lastSentAt'])
@Index('uq_customer_reset_grant_hash', ['resetGrantHash'], {
  unique: true,
  where: 'reset_grant_hash IS NOT NULL',
})
export class CustomerPasswordResetChallenge {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'customer_id', type: 'uuid' }) customerId!: string;
  @ManyToOne(() => Customer, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customer_id' })
  customer!: Customer;
  @Column({ name: 'otp_mac', type: 'varchar', length: 64 }) otpMac!: string;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt!: Date;
  @Column({ name: 'last_sent_at', type: 'timestamptz' }) lastSentAt!: Date;
  @Column({ name: 'attempt_count', type: 'integer', default: 0 })
  attemptCount!: number;
  @Column({ name: 'max_attempts', type: 'integer', default: 5 })
  maxAttempts!: number;
  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt!: Date | null;
  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;
  @Column({ name: 'consumed_at', type: 'timestamptz', nullable: true })
  consumedAt!: Date | null;
  @Column({
    name: 'reset_grant_hash',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  resetGrantHash!: string | null;
  @Column({ name: 'grant_expires_at', type: 'timestamptz', nullable: true })
  grantExpiresAt!: Date | null;
  @Column({ name: 'grant_used_at', type: 'timestamptz', nullable: true })
  grantUsedAt!: Date | null;
  @Column({
    name: 'delivery_status',
    type: 'varchar',
    length: 12,
    default: 'pending',
  })
  deliveryStatus!: string;
  @Column({
    name: 'provider_message_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  providerMessageId!: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
