import { ApiProperty } from '@nestjs/swagger';
import { ContentService } from '../entities/content-service.entity';
import { UrlUtil } from '../../../common/utils/url.util';

export class PublicContentServiceMediaDto {
  @ApiProperty({
    description:
      'URL pública segura de CDN o almacenamiento para renderizar la imagen',
    example: 'https://cdn.example.com/content/services/cloud-consulting.png',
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
    description: 'Texto descriptivo accesible de la imagen (alt text)',
    example: 'Consultoría en Transformación Digital',
  })
  alt!: string;
}

export class PublicContentServiceResponseDto {
  @ApiProperty({
    description: 'Identificador único del servicio',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  id!: string;

  @ApiProperty({
    description: 'Título público del servicio',
    example: 'Consultoría en Transformación Digital',
  })
  title!: string;

  @ApiProperty({
    description: 'Descripción detallada del servicio ofrecido',
    example:
      'Acompañamos a tu empresa en la modernización de procesos clave mediante tecnologías de nube y automatización avanzada.',
  })
  description!: string;

  @ApiProperty({
    description: 'Posición ordinal en el catálogo público (1 a 6)',
    example: 1,
    minimum: 1,
    maximum: 6,
  })
  position!: number;

  @ApiProperty({
    description:
      'Metadatos públicos sanitizados de la imagen asociada (o null si no tiene)',
    type: () => PublicContentServiceMediaDto,
    nullable: true,
  })
  image!: PublicContentServiceMediaDto | null;

  /**
   * Mapea y sanitiza una entidad ContentService para exposición pública.
   * Oculta estrictamente: status, deletedAt, storageKey, checksumSha256,
   * timestamps de auditoría y rutas físicas internas del servidor.
   */
  static fromEntity(service: ContentService): PublicContentServiceResponseDto {
    const dto = new PublicContentServiceResponseDto();
    dto.id = service.id;
    dto.title = service.title;
    dto.description = service.description;
    dto.position = service.position;

    if (service.imageAsset) {
      dto.image = {
        publicUrl: UrlUtil.resolveImageUrl(service.imageAsset.publicUrl) ?? '',
        widthPx: service.imageAsset.widthPx ?? null,
        heightPx: service.imageAsset.heightPx ?? null,
        alt: service.title || service.imageAsset.originalName || 'Servicio',
      };
    } else {
      dto.image = null;
    }

    return dto;
  }
}

export class PublicContentServiceEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-24T22:40:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): PublicContentServiceEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
