import { Controller, Get, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ContentAboutUsAdminService } from '../services/content-about-us-admin.service';
import { PublicAboutUsResponseDto } from '../dto/public-about-us-response.dto';

@ApiTags('Public - Content About Us')
@Controller('public/content/about-us')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class ContentAboutUsPublicController {
  constructor(
    private readonly aboutUsService: ContentAboutUsAdminService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Consultar contenido público de Sobre Nosotros',
    description:
      'Retorna el snapshot publicado de los 3 bloques de Sobre Nosotros (HISTORY, MISSION, VISION) en orden determinista. Excluye borradores, claves de almacenamiento internas, checksums y metadatos de auditoría.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Snapshot público de Sobre Nosotros obtenido exitosamente.',
    type: PublicAboutUsResponseDto,
  })
  @ApiResponse({
    status: 404,
    description:
      'La página de Sobre Nosotros aún no ha sido publicada o no se encuentra disponible.',
  })
  async getPublicAboutUs(): Promise<PublicAboutUsResponseDto> {
    return this.aboutUsService.getPublicAboutUs();
  }
}
