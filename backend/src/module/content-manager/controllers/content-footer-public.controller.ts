import { Controller, Get, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ContentFooterService } from '../services/content-footer.service';
import { PublicFooterResponseDto } from '../dto/footer-response.dto';

@ApiTags('Public - Content Footer')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('public/content/home/footer')
export class ContentFooterPublicController {
  constructor(
    private readonly contentFooterService: ContentFooterService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Consultar configuración pública del pie de página',
    description:
      'Retorna la información de contacto institucional y redes sociales para despliegue en storefront público sin exponer identificadores internos ni datos de auditoría.',
  })
  @ApiResponse({
    status: 200,
    description: 'Configuración pública del footer obtenida exitosamente.',
    type: PublicFooterResponseDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Configuración de pie de página no encontrada.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getFooterPublic(): Promise<PublicFooterResponseDto> {
    return this.contentFooterService.getFooterPublic();
  }
}
