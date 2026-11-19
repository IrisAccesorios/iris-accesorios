import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
  Index,
} from 'typeorm';
import { User } from './user.entity';
import { ModuleCode } from '../enums/module-code.enum';

@Entity('user_module_permissions')
@Unique('UQ_user_module_permissions_user_module', ['userId', 'moduleCode'])
@Index('IDX_user_module_permissions_module_user', ['moduleCode', 'userId'])
export class UserModulePermission {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: false })
  userId!: string;

  @Column({
    name: 'module_code',
    type: 'varchar',
    length: 50,
    nullable: false,
  })
  moduleCode!: ModuleCode;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => User, (user) => user.modulePermissions, {
    onDelete: 'NO ACTION',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user!: User;
}
