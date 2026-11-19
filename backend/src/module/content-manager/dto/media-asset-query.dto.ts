import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class MediaAssetQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Filtrar por tipo MIME (ej. image/jpeg, image/png)',
    example: 'image/webp',
  })
  @IsOptional()
  @IsString()
  mimeType?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por extensión de archivo (ej. jpg, webp, pdf)',
    example: 'webp',
  })
  @IsOptional()
  @IsString()
  extension?: string;
}
