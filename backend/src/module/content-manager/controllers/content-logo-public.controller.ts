import {
  Controller,
  Get,
  Param,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ContentLogoService } from '../services/content-logo.service';
import {
  ContentLogoPublicResponseDto,
  ContentLogoEnvelopeDto,
} from '../dto/content-logo-response.dto';

@ApiTags('Public - Content Logo')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('public/content/home/logo')
export class ContentLogoPublicController {
  constructor(private readonly contentLogoService: ContentLogoService) {}

  @Get(':placement')
  @ApiOperation({
    summary: 'Consultar logo ERP, header o footer, con fallback declarado',
  })
  async getPublicLogoByPlacement(@Param('placement') placement: string) {
    const state =
      await this.contentLogoService.getResolvedLogoConfig(placement);
    return ContentLogoEnvelopeDto.wrap(
      ContentLogoPublicResponseDto.fromResolved(state),
    );
  }

  @Get()
  @ApiOperation({
    summary:
      'Consultar metadatos públicos del logotipo activo para renderizado en storefront',
  })
  @ApiResponse({
    status: 200,
    description:
      'Metadatos públicos del logotipo obtenidos exitosamente (sin datos sensibles).',
    type: ContentLogoPublicResponseDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Logo no configurado en el sistema.',
  })
  @ApiResponse({ status: 500, description: 'Error interno del servidor.' })
  async getPublicLogo() {
    const logo = await this.contentLogoService.getLogoConfig();
    return ContentLogoEnvelopeDto.wrap(
      ContentLogoPublicResponseDto.fromEntity(logo),
    );
  }
}
