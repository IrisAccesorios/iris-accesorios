import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
  UseGuards,
  UsePipes,
  ValidationPipe,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiBody,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard as PermissionGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ContentTermsService } from '../services/content-terms.service';
import { UpdateLegalDocumentDto } from '../dto/update-legal-document.dto';
import {
  TermsAdminResponseDto,
  TermsEnvelopeDto,
} from '../dto/terms-admin-response.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

@ApiTags('Admin - Content Legal Terms')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('admin/content/legal/terms')
export class ContentTermsAdminController {
  constructor(private readonly contentTermsService: ContentTermsService) {}

  private extractUserContext(req: any): CurrentUserContext {
    return {
      userId: req?.user?.id || req?.user?.userId,
      email: req?.user?.email,
      ipAddress: req?.ip || req?.connection?.remoteAddress,
      userAgent: req?.headers?.['user-agent'],
      roles: req?.user?.roles,
    };
  }

  @Get()
  @RequirePermissions('CONTENT_READ')
  @ApiOperation({
    summary: 'Consultar borrador y metadatos de Términos y Condiciones',
    description:
      'Retorna el documento de Términos y Condiciones exponiendo estrictamente el snapshot de borrador (draftContent), fechas de auditoría y estado.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Documento administrativo de Términos y Condiciones obtenido exitosamente.',
    type: TermsAdminResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'No autenticado. Token JWT ausente o inválido.',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado. Permiso CONTENT_READ requerido.',
  })
  @ApiResponse({
    status: 404,
    description: 'Documento de Términos y Condiciones no inicializado.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getAdminTerms(): Promise<TermsEnvelopeDto<TermsAdminResponseDto>> {
    const terms = await this.contentTermsService.getAdminTerms();
    return TermsEnvelopeDto.wrap(terms);
  }

  @Patch()
  @RequirePermissions('CONTENT_WRITE')
  @ApiOperation({
    summary: 'Actualizar snapshot de borrador de Términos y Condiciones',
    description:
      'Actualiza el draftContent del documento validando estrictamente la ausencia de HTML y el orden continuo de las secciones. Mantiene inalterado el contenido publicado actual.',
  })
  @ApiBody({
    type: UpdateLegalDocumentDto,
    description: 'Estructura JSON de contenido legal a asignar al borrador',
  })
  @ApiResponse({
    status: 200,
    description: 'Borrador de Términos y Condiciones actualizado exitosamente.',
    type: TermsAdminResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Estructura JSON inválida, etiquetas HTML detectadas o error en el orden de secciones.',
  })
  @ApiResponse({
    status: 401,
    description: 'No autenticado. Token JWT ausente o inválido.',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado. Permiso CONTENT_WRITE requerido.',
  })
  @ApiResponse({
    status: 404,
    description: 'Documento de Términos y Condiciones no inicializado.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async updateTermsDraft(
    @Body() dto: UpdateLegalDocumentDto,
    @Req() req: any,
  ): Promise<TermsEnvelopeDto<TermsAdminResponseDto>> {
    const userContext = this.extractUserContext(req);
    const updated = await this.contentTermsService.updateTermsDraft(
      dto,
      userContext,
    );
    return TermsEnvelopeDto.wrap(updated);
  }

  @Post('publish')
  @RequirePermissions('CONTENT_PUBLISH')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Publicar atómicamente el borrador de Términos y Condiciones',
    description:
      'Promueve el borrador validado al snapshot publicado bajo bloqueo pesimista de escritura (FOR UPDATE). Valida que exista al menos una sección con contenido útil.',
  })
  @ApiResponse({
    status: 200,
    description: 'Términos y Condiciones publicados exitosamente.',
  })
  @ApiResponse({
    status: 401,
    description: 'No autenticado. Token JWT ausente o inválido.',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado. Permiso CONTENT_PUBLISH requerido.',
  })
  @ApiResponse({
    status: 404,
    description: 'Documento de Términos y Condiciones no inicializado.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Conflicto: No se pueden publicar Términos y Condiciones vacíos o sin secciones válidas.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async publishTerms(
    @Req() req: any,
  ): Promise<TermsEnvelopeDto<{ message: string }>> {
    const userContext = this.extractUserContext(req);
    await this.contentTermsService.publishTerms(userContext);
    return TermsEnvelopeDto.wrap({
      message: 'Términos y Condiciones publicados exitosamente',
    });
  }
}
