import { ApiProperty } from '@nestjs/swagger';
import { ContentService } from '../entities/content-service.entity';
import { UrlUtil } from '../../../common/utils/url.util';
import { ContentServiceStatus } from '../enums/content-service-status.enum';

export class ContentServiceMediaDto {
  @ApiProperty({
    description: 'UUID del asset multimedia de la imagen del servicio',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    description:
      'URL pública segura de CDN o almacenamiento para renderizar la imagen',
    example: 'https://cdn.example.com/content/services/service-1.png',
  })
  publicUrl!: string;

  @ApiProperty({
    description: 'Ancho en píxeles de la imagen',
    example: 600,
    nullable: true,
  })
  widthPx!: number | null;

  @ApiProperty({
    description: 'Alto en píxeles de la imagen',
    example: 800,
    nullable: true,
  })
  heightPx!: number | null;

  @ApiProperty({
    description: 'Nombre descriptivo original del archivo',
    example: 'cloud-consulting-service.png',
  })
  originalName!: string;
}

export class ContentServiceResponseDto {
  @ApiProperty({
    description: 'UUID único del servicio',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  id!: string;

  @ApiProperty({
    description: 'Título del servicio',
    example: 'Consultoría en Transformación Digital',
  })
  title!: string;

  @ApiProperty({
    description: 'Descripción detallada del servicio',
    example:
      'Acompañamos a tu empresa en la modernización de procesos clave mediante tecnologías de nube.',
  })
  description!: string;

  @ApiProperty({
    description: 'Posición ordinal en el catálogo (1 a 6)',
    example: 1,
  })
  position!: number;

  @ApiProperty({
    description: 'Estado de publicación del servicio',
    enum: ContentServiceStatus,
    example: ContentServiceStatus.PUBLISHED,
  })
  status!: ContentServiceStatus;

  @ApiProperty({
    description: 'Fecha de creación del registro',
    example: '2026-09-24T20:00:00.000Z',
  })
  createdAt!: string;

  @ApiProperty({
    description: 'Fecha de última actualización',
    example: '2026-09-24T22:00:00.000Z',
  })
  updatedAt!: string;

  @ApiProperty({
    description:
      'Objeto de imagen sanitizado asociado al servicio (o null si no tiene imagen)',
    type: () => ContentServiceMediaDto,
    nullable: true,
  })
  image!: ContentServiceMediaDto | null;

  /**
   * Mapea una entidad ContentService a su DTO de respuesta seguro.
   * Oculta estrictamente: storageKey, checksumSha256, deletedAt y rutas físicas internas.
   */
  static fromEntity(entity: ContentService): ContentServiceResponseDto {
    const dto = new ContentServiceResponseDto();
    dto.id = entity.id;
    dto.title = entity.title;
    dto.description = entity.description;
    dto.position = entity.position;
    dto.status = entity.status;
    dto.createdAt = entity.createdAt
      ? new Date(entity.createdAt).toISOString()
      : new Date().toISOString();
    dto.updatedAt = entity.updatedAt
      ? new Date(entity.updatedAt).toISOString()
      : new Date().toISOString();

    if (entity.imageAsset) {
      dto.image = {
        id: entity.imageAsset.id,
        publicUrl: UrlUtil.resolveImageUrl(entity.imageAsset.publicUrl) ?? '',
        widthPx: entity.imageAsset.widthPx ?? null,
        heightPx: entity.imageAsset.heightPx ?? null,
        originalName: entity.imageAsset.originalName,
      };
    } else {
      dto.image = null;
    }

    return dto;
  }
}

export class ContentServiceEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-24T22:00:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): ContentServiceEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
