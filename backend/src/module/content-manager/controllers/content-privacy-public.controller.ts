import { Controller, Get, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ContentPrivacyService } from '../services/content-privacy.service';
import { PublicPrivacyResponseDto } from '../dto/public-privacy-response.dto';

@ApiTags('Public - Content Legal Privacy')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('public/content/legal/privacy')
export class ContentPrivacyPublicController {
  constructor(
    private readonly contentPrivacyService: ContentPrivacyService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Consultar Política de Privacidad vigente para storefront público',
    description:
      'Retorna exclusivamente la versión publicada de la Política de Privacidad. Arroja 404 si el documento aún no ha sido publicado.',
  })
  @ApiResponse({
    status: 200,
    description: 'Política de Privacidad pública obtenida exitosamente.',
    type: PublicPrivacyResponseDto,
  })
  @ApiResponse({
    status: 404,
    description: 'La Política de Privacidad aún no ha sido publicada.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getPublicPrivacy(): Promise<PublicPrivacyResponseDto> {
    return this.contentPrivacyService.getPublicPrivacy();
  }
}
