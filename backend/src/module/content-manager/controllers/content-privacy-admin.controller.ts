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
import { ContentPrivacyService } from '../services/content-privacy.service';
import { UpdateLegalDocumentDto } from '../dto/update-legal-document.dto';
import {
  PrivacyAdminResponseDto,
  PrivacyEnvelopeDto,
} from '../dto/privacy-admin-response.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

@ApiTags('Admin - Content Legal Privacy')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('admin/content/legal/privacy')
export class ContentPrivacyAdminController {
  constructor(private readonly contentPrivacyService: ContentPrivacyService) {}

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
    summary: 'Consultar borrador y metadatos de Política de Privacidad',
    description:
      'Retorna el documento de Política de Privacidad exponiendo estrictamente el snapshot de borrador (draftContent), fechas de auditoría y estado.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Documento administrativo de Política de Privacidad obtenido exitosamente.',
    type: PrivacyAdminResponseDto,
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
    description: 'Documento de Política de Privacidad no inicializado.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getAdminPrivacy(): Promise<
    PrivacyEnvelopeDto<PrivacyAdminResponseDto>
  > {
    const privacy = await this.contentPrivacyService.getAdminPrivacy();
    return PrivacyEnvelopeDto.wrap(privacy);
  }

  @Patch()
  @RequirePermissions('CONTENT_WRITE')
  @ApiOperation({
    summary: 'Actualizar snapshot de borrador de Política de Privacidad',
    description:
      'Actualiza el draftContent del documento validando estrictamente la ausencia de HTML y el orden continuo de las secciones. Mantiene inalterado el contenido publicado actual.',
  })
  @ApiBody({
    type: UpdateLegalDocumentDto,
    description: 'Estructura JSON de contenido legal a asignar al borrador',
  })
  @ApiResponse({
    status: 200,
    description: 'Borrador de Política de Privacidad actualizado exitosamente.',
    type: PrivacyAdminResponseDto,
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
    description: 'Documento de Política de Privacidad no inicializado.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async updatePrivacyDraft(
    @Body() dto: UpdateLegalDocumentDto,
    @Req() req: any,
  ): Promise<PrivacyEnvelopeDto<PrivacyAdminResponseDto>> {
    const userContext = this.extractUserContext(req);
    const updated = await this.contentPrivacyService.updatePrivacyDraft(
      dto,
      userContext,
    );
    return PrivacyEnvelopeDto.wrap(updated);
  }

  @Post('publish')
  @RequirePermissions('CONTENT_PUBLISH')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Publicar atómicamente el borrador de Política de Privacidad',
    description:
      'Promueve el borrador validado al snapshot publicado bajo bloqueo pesimista de escritura (FOR UPDATE). Valida que exista al menos una sección con contenido útil.',
  })
  @ApiResponse({
    status: 200,
    description: 'Política de Privacidad publicada exitosamente.',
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
    description: 'Documento de Política de Privacidad no inicializado.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Conflicto: No se puede publicar una Política de Privacidad vacía o sin secciones válidas.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async publishPrivacy(
    @Req() req: any,
  ): Promise<PrivacyEnvelopeDto<{ message: string }>> {
    const userContext = this.extractUserContext(req);
    await this.contentPrivacyService.publishPrivacy(userContext);
    return PrivacyEnvelopeDto.wrap({
      message: 'Política de Privacidad publicada exitosamente',
    });
  }
}
