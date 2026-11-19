import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PosService } from '../entities/pos-service.entity';
import { ServiceStatus } from '../enums/service-status.enum';

export class PosServiceResponseDto {
  @ApiProperty({ description: 'Identificador único UUIDv4 del servicio' })
  id!: string;

  @ApiProperty({ example: 'Mantenimiento Preventivo Equipo POS' })
  name!: string;

  @ApiPropertyOptional({ example: 'Limpieza e inspección de hardware' })
  description!: string | null;

  @ApiProperty({ enum: ServiceStatus })
  status!: ServiceStatus;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  static fromEntity(service: PosService): PosServiceResponseDto {
    const dto = new PosServiceResponseDto();
    dto.id = service.id;
    dto.name = service.name;
    dto.description = service.description ?? null;
    dto.status = service.status;
    dto.createdAt = service.createdAt;
    dto.updatedAt = service.updatedAt;
    return dto;
  }
}
