import {
  IsNotEmpty,
  IsString,
  Length,
  IsOptional,
  IsEnum,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ServiceStatus } from '../enums/service-status.enum';

export class CreatePosServiceDto {
  @ApiProperty({
    example: 'Instalación y Configuración Software POS',
    description: 'Nombre único del servicio comercial (2 a 200 caracteres)',
  })
  @IsNotEmpty({ message: 'El nombre del servicio es obligatorio' })
  @IsString({ message: 'El nombre debe ser una cadena de texto' })
  @Length(2, 200, {
    message: 'El nombre del servicio debe tener entre 2 y 200 caracteres',
  })
  name!: string;

  @ApiPropertyOptional({
    example: 'Servicio técnico especializado en sitio',
    description: 'Descripción detallada del servicio',
  })
  @IsOptional()
  @IsString({ message: 'La descripción debe ser una cadena de texto' })
  description?: string;

  @ApiPropertyOptional({
    enum: ServiceStatus,
    default: ServiceStatus.ACTIVE,
    description: 'Estado inicial del servicio (ACTIVE / INACTIVE)',
  })
  @IsOptional()
  @IsEnum(ServiceStatus, {
    message: 'El estado debe ser ACTIVE o INACTIVE',
  })
  status?: ServiceStatus;
}
