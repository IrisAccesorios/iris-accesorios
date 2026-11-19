import { Controller, Get, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ContentTermsService } from '../services/content-terms.service';
import { PublicTermsResponseDto } from '../dto/public-terms-response.dto';

@ApiTags('Public - Content Legal Terms')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('public/content/legal/terms')
export class ContentTermsPublicController {
  constructor(
    private readonly contentTermsService: ContentTermsService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Consultar Términos y Condiciones vigentes para storefront público',
    description:
      'Retorna exclusivamente la versión publicada de los Términos y Condiciones. Arroja 404 si el documento aún no ha sido publicado.',
  })
  @ApiResponse({
    status: 200,
    description: 'Términos y Condiciones públicos obtenidos exitosamente.',
    type: PublicTermsResponseDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Los Términos y Condiciones aún no han sido publicados.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getPublicTerms(): Promise<PublicTermsResponseDto> {
    return this.contentTermsService.getPublicTerms();
  }
}
