import { IsOptional, IsString, IsEnum } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationDto } from '../../../common/dto/pagination.dto';
import { ServiceStatus } from '../enums/service-status.enum';

export class GetPosServicesQueryDto extends PaginationDto {
  @ApiPropertyOptional({
    description: 'Búsqueda parcial por nombre o descripción del servicio',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    enum: ServiceStatus,
    description: 'Filtrar por estado del servicio (default: ACTIVE)',
  })
  @IsOptional()
  @IsEnum(ServiceStatus)
  status?: ServiceStatus;
}
