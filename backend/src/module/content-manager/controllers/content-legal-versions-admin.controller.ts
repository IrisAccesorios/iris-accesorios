import {
  Controller,
  Get,
  Param,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequireAnyPermission } from '../../../common/decorators/permissions.decorator';
import { LegalAcceptanceService } from '../../legal/services/legal-acceptance.service';
import { LegalDocumentHistoricalVersionResponseDto } from '../dto/legal-document-historical-version-response.dto';

@ApiTags('Admin - Content Legal Versions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('admin/content/legal')
export class ContentLegalVersionsAdminController {
  constructor(
    private readonly legalAcceptanceService: LegalAcceptanceService,
  ) {}

  @Get('versions/:versionId')
  @RequireAnyPermission('customers:read', 'orders:read', 'content:read')
  @ApiOperation({
    summary:
      'Consultar documento legal histórico aceptado por versionId (BE-03)',
    description:
      'Permite a usuarios autorizados para consultar evidencia en Clientes ("customers:read"), Ventas ("orders:read") o CMS ("content:read") abrir y visualizar el contenido estructurado exacto de la versión aceptada. Retorna el texto íntegro preservado.',
  })
  @ApiParam({
    name: 'versionId',
    description: 'Identificador estable de la versión legal (UUID o hash)',
    example: 'cf929a8e-9d5a-4686-9d28-526342a3ec79',
  })
  @ApiResponse({
    status: 200,
    description:
      'Versión histórica del documento legal recuperada exitosamente con secciones completas.',
    type: LegalDocumentHistoricalVersionResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Identificador de versión con formato inválido (INVALID_LEGAL_VERSION_ID).',
  })
  @ApiResponse({
    status: 401,
    description: 'No autenticado. Token JWT ausente o inválido.',
  })
  @ApiResponse({
    status: 403,
    description:
      'Acceso denegado. Se requiere al menos uno de los permisos: customers:read, orders:read o content:read.',
  })
  @ApiResponse({
    status: 404,
    description:
      'La versión solicitada carece de contenido histórico recuperable (LEGAL_DOCUMENT_VERSION_NOT_FOUND).',
  })
  async getHistoricalVersion(
    @Param('versionId') versionId: string,
  ): Promise<{ success: boolean; data: any }> {
    const version =
      await this.legalAcceptanceService.findLegalDocumentVersion(versionId);

    return {
      success: true,
      data: version,
    };
  }
}
