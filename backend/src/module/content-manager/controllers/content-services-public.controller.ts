import { Controller, Get, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ContentServicesAdminService } from '../services/content-services-admin.service';
import { PublicContentServiceResponseDto } from '../dto/public-content-service-response.dto';

@ApiTags('Public - Content Services')
@Controller('public/content/home/services')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class ContentServicesPublicController {
  constructor(
    private readonly contentServicesAdminService: ContentServicesAdminService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Consultar catálogo público de servicios',
    description:
      'Retorna exclusivamente servicios activos en estado PUBLISHED y vigentes (deletedAt IS NULL), ordenados ascendentemente por su posición ordinal (1 a 6). Excluye estrictamente borradores (DRAFT), soft-deleted y campos de infraestructura o auditoría (storageKey, checksums, timestamps).',
  })
  @ApiResponse({
    status: 200,
    description:
      'Arreglo público ordenado de servicios vigentes en estado PUBLISHED.',
    type: [PublicContentServiceResponseDto],
  })
  async getPublicServices(): Promise<PublicContentServiceResponseDto[]> {
    return this.contentServicesAdminService.findPublicServices();
  }
}
