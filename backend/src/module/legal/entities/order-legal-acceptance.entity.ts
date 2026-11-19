import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { LegalDocType } from '../dto/legal-acceptance.dto';

@Entity('order_legal_acceptances')
@Index('uq_order_legal_acceptance', ['orderId', 'documentType', 'versionId'], {
  unique: true,
})
@Index('idx_order_legal_acceptance_order', ['orderId'])
export class OrderLegalAcceptance {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @Column({
    name: 'document_type',
    type: 'varchar',
    length: 20,
  })
  documentType!: LegalDocType;

  @Column({
    name: 'version_id',
    type: 'varchar',
    length: 64,
  })
  versionId!: string;

  @Column({
    name: 'accepted_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  acceptedAt!: Date;

  @Column({
    name: 'ip_address',
    type: 'varchar',
    length: 45,
    nullable: true,
  })
  ipAddress?: string | null;

  @Column({
    name: 'user_agent',
    type: 'text',
    nullable: true,
  })
  userAgent?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
