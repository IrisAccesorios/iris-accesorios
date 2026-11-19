import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
} from 'typeorm';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ServiceStatus } from '../enums/service-status.enum';

@Entity('pos_services')
@Index(['status'])
@Index(['createdAt'])
export class PosService {
  @ApiProperty({ description: 'ID único UUIDv4 del servicio' })
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ApiProperty({ example: 'Instalación y Configuración Software POS' })
  @Column({ type: 'varchar', length: 200, nullable: false })
  name!: string;

  @ApiPropertyOptional({ example: 'Servicio técnico especializado en sitio' })
  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @ApiProperty({ enum: ServiceStatus, default: ServiceStatus.ACTIVE })
  @Column({
    type: 'enum',
    enum: ServiceStatus,
    enumName: 'pos_service_status_enum',
    default: ServiceStatus.ACTIVE,
    nullable: false,
  })
  status!: ServiceStatus;

  @ApiProperty()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ApiProperty()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;
}
