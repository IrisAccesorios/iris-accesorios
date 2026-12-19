import { ApiProperty } from '@nestjs/swagger';
import { ContentFooterConfig } from '../entities/content-footer-config.entity';

export class PublicFooterResponseDto {
  @ApiProperty({
    description: 'Dirección física de la empresa',
    example: 'Av. Reforma 222, Piso 10, Cuauhtémoc, CDMX',
    nullable: true,
  })
  address!: string | null;

  @ApiProperty({
    description: 'Correo electrónico de contacto global',
    example: 'contacto@enterprise.com',
    nullable: true,
  })
  email!: string | null;

  @ApiProperty({
    description: 'Teléfono de contacto con formato de texto preservado',
    example: '+52 55 1234 5678',
    nullable: true,
  })
  phone!: string | null;

  @ApiProperty({
    description: 'Enlace al perfil de Facebook',
    example: 'https://facebook.com/enterprise',
    nullable: true,
  })
  facebookUrl!: string | null;

  @ApiProperty({
    description: 'Enlace al perfil de Instagram',
    example: 'https://instagram.com/enterprise',
    nullable: true,
  })
  instagramUrl!: string | null;

  @ApiProperty({
    description: 'Enlace al perfil de TikTok',
    example: 'https://tiktok.com/@enterprise',
    nullable: true,
  })
  tiktokUrl!: string | null;

  @ApiProperty({
    description: 'Enlace al perfil de X / Twitter',
    example: 'https://x.com/enterprise',
    nullable: true,
  })
  xUrl!: string | null;

  @ApiProperty({
    description: 'Descripción o texto institucional en el pie de página',
    example:
      'Empresa líder en soluciones digitales para el sector corporativo.',
    nullable: true,
  })
  description!: string | null;

  static fromEntity(entity: ContentFooterConfig): PublicFooterResponseDto {
    return {
      address: entity.address ?? null,
      email: entity.email ?? null,
      phone: entity.phone ?? null,
      facebookUrl: entity.facebookUrl ?? null,
      instagramUrl: entity.instagramUrl ?? null,
      tiktokUrl: entity.tiktokUrl ?? null,
      xUrl: entity.xUrl ?? null,
      description: entity.description ?? null,
    };
  }
}

export class FooterAdminResponseDto extends PublicFooterResponseDto {
  @ApiProperty({
    description: 'UUID identificador de la configuración del footer',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    description: 'Identificador único de singleton',
    example: 1,
  })
  singletonKey!: number;

  @ApiProperty({
    description: 'Fecha de creación del registro',
    example: '2026-09-25T12:00:00.000Z',
  })
  createdAt!: Date;

  @ApiProperty({
    description: 'Fecha de última actualización del registro',
    example: '2026-09-25T12:00:00.000Z',
  })
  updatedAt!: Date;

  static override fromEntity(
    entity: ContentFooterConfig,
  ): FooterAdminResponseDto {
    return {
      id: entity.id,
      singletonKey: entity.singletonKey,
      address: entity.address ?? null,
      email: entity.email ?? null,
      phone: entity.phone ?? null,
      facebookUrl: entity.facebookUrl ?? null,
      instagramUrl: entity.instagramUrl ?? null,
      tiktokUrl: entity.tiktokUrl ?? null,
      xUrl: entity.xUrl ?? null,
      description: entity.description ?? null,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }
}

export class FooterResponseDto extends FooterAdminResponseDto {}

export class FooterEnvelopeDto<T> {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty()
  data!: T;

  @ApiProperty({ example: '2026-09-25T18:30:00.000Z' })
  timestamp!: string;

  static wrap<T>(data: T): FooterEnvelopeDto<T> {
    return {
      success: true,
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
