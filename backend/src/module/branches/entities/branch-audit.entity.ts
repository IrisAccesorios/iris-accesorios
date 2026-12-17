import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('branch_audits')
@Index('IDX_branch_audits_branch_created', ['branchId', 'createdAt'])
export class BranchAudit {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'branch_id', type: 'uuid' })
  branchId!: string;

  @Column({ name: 'actor_id', type: 'uuid', nullable: true })
  actorId!: string | null;

  @Column({ type: 'varchar', length: 20 })
  action!: string;

  @Column({ name: 'previous_state', type: 'jsonb', nullable: true })
  previousState!: Record<string, unknown> | null;

  @Column({ name: 'new_state', type: 'jsonb' })
  newState!: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
