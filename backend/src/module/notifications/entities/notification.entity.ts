import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { NotificationPriority } from '../enums/notification-priority.enum';
import { NotificationStatus } from '../enums/notification-status.enum';

@Entity('notifications')
@Index('IDX_notifications_user_created', ['userId', 'createdAt'])
@Index(
  'IDX_notifications_user_read_created',
  ['userId', 'isRead', 'createdAt'],
  {
    where: '"deleted_at" IS NULL',
  },
)
@Index('IDX_notifications_module', ['module'])
@Index('IDX_notifications_priority', ['priority'])
@Index('IDX_notifications_status', ['status'])
@Index('IDX_notifications_reference', ['referenceType', 'referenceId'], {
  where: '"reference_id" IS NOT NULL AND "deleted_at" IS NULL',
})
@Index('UQ_notifications_recipient_event', ['userId', 'idempotencyKey'], {
  unique: true,
  where: '"idempotency_key" IS NOT NULL',
})
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: false })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ name: 'module', type: 'varchar', length: 50, nullable: false })
  module!: string;

  @Column({ name: 'type', type: 'varchar', length: 80, nullable: false })
  type!: string;

  @Column({ name: 'title', type: 'varchar', length: 160, nullable: false })
  title!: string;

  @Column({ name: 'message', type: 'text', nullable: false })
  message!: string;

  @Column({
    name: 'priority',
    type: 'enum',
    enum: NotificationPriority,
    enumName: 'notification_priority_enum',
    default: NotificationPriority.MEDIUM,
  })
  priority!: NotificationPriority;

  @Column({
    name: 'status',
    type: 'enum',
    enum: NotificationStatus,
    enumName: 'notification_status_enum',
    default: NotificationStatus.NEW,
  })
  status!: NotificationStatus;

  @Column({ name: 'is_read', type: 'boolean', default: false, nullable: false })
  isRead!: boolean;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt?: Date | null;

  @Column({ name: 'reference_id', type: 'uuid', nullable: true })
  referenceId?: string | null;

  @Column({
    name: 'reference_type',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  referenceType?: string | null;

  @Column({
    name: 'idempotency_key',
    type: 'varchar',
    length: 140,
    nullable: true,
  })
  idempotencyKey?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt?: Date | null;
}
