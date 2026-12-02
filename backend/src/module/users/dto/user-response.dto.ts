import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Expose, Type } from 'class-transformer';

export class RoleResponseDto {
  @ApiProperty({ example: 'b3b16384-c113-49cd-b5d6-8c4d5865dec2' })
  @Expose()
  id!: string;

  @ApiProperty({ example: 'EMPLEADO' })
  @Expose()
  name!: string;

  @ApiPropertyOptional({ example: 'Empleado ERP', nullable: true })
  @Expose()
  description!: string | null;
}

export class UserResponseDto {
  @ApiProperty({ example: 'f8d3848b-d113-49cd-a5d6-8c4d5865dec9' })
  @Expose()
  id!: string;

  @ApiProperty({ example: 'juan.perez' })
  @Expose()
  username!: string;

  @ApiProperty({ example: 'Juan' })
  @Expose()
  firstName!: string;

  @ApiProperty({ example: 'Pérez' })
  @Expose()
  lastName!: string;

  @ApiProperty({ example: 'juan.perez@ecommerce.local' })
  @Expose()
  email!: string;

  @ApiPropertyOptional({ example: '+503 7123-4567', nullable: true })
  @Expose()
  phone?: string | null;

  @ApiProperty({ example: true })
  @Expose()
  isActive!: boolean;

  @ApiProperty({ example: false })
  @Expose()
  isBlocked!: boolean;

  @ApiProperty({ example: true })
  @Expose()
  mustChangePassword!: boolean;

  @ApiProperty({ example: 0 })
  @Expose()
  failedLoginAttempts!: number;

  @ApiPropertyOptional({ example: null, nullable: true })
  @Expose()
  lockedUntil!: Date | null;

  @ApiProperty({ example: '2026-07-22T21:29:03.000Z' })
  @Expose()
  createdAt!: Date;

  @ApiProperty({ example: '2026-07-22T21:29:03.000Z' })
  @Expose()
  updatedAt!: Date;

  @ApiProperty({ type: () => [RoleResponseDto] })
  @Expose()
  @Type(() => RoleResponseDto)
  roles!: RoleResponseDto[];

  @ApiPropertyOptional({ type: [String], example: ['dashboard', 'orders'] })
  @Expose()
  modulePermissions?: string[];

  @ApiPropertyOptional({ type: [String], example: ['users:read'] })
  @Expose()
  permissions?: string[];
}
