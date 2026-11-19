import {
  Controller,
  Get,
  Patch,
  Body,
  UseGuards,
  UsePipes,
  ValidationPipe,
  Req,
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
import { Permissions } from '../../../common/decorators/permissions.decorator';
import {
  CONTENT_READ,
  CONTENT_WRITE,
} from '../constants/content-manager.constants';
import { ContentFooterService } from '../services/content-footer.service';
import { UpdateFooterDto } from '../dto/update-footer.dto';
import {
  FooterAdminResponseDto,
  FooterEnvelopeDto,
} from '../dto/footer-response.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

@ApiTags('Admin - Content Footer')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('admin/content/home/footer')
export class ContentFooterAdminController {
  constructor(private readonly contentFooterService: ContentFooterService) {}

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
  @Permissions(CONTENT_READ)
  @RequirePermissions(CONTENT_READ)
  @ApiOperation({
    summary:
      'Consultar configuración administrativa completa del pie de página',
    description:
      'Retorna la configuración singleton del pie de página con datos de contacto, enlaces de redes sociales, identificador único y marcas de tiempo de auditoría.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Configuración administrativa del footer obtenida exitosamente.',
    type: FooterAdminResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'No autenticado. Token JWT ausente o expirado.',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado. Permiso CONTENT_READ requerido.',
  })
  @ApiResponse({
    status: 404,
    description: 'Configuración de pie de página no encontrada.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getFooterAdmin(): Promise<FooterEnvelopeDto<FooterAdminResponseDto>> {
    const footer = await this.contentFooterService.getFooterAdmin();
    return FooterEnvelopeDto.wrap(footer);
  }

  @Patch()
  @Permissions(CONTENT_WRITE)
  @RequirePermissions(CONTENT_WRITE)
  @ApiOperation({
    summary:
      'Actualización parcial no destructiva de la configuración del pie de página',
    description:
      'Permite actualizar uno o más campos del footer corporativo bajo bloqueo de fila pesimista. Los campos omitidos conservan su valor actual y las cadenas vacías se transforman en null.',
  })
  @ApiBody({
    type: UpdateFooterDto,
    description: 'Propiedades a actualizar en el pie de página corporativo',
  })
  @ApiResponse({
    status: 200,
    description: 'Configuración del footer actualizada exitosamente.',
    type: FooterAdminResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Cuerpo de solicitud inválido o error de validación en los campos proporcionados.',
  })
  @ApiResponse({
    status: 401,
    description: 'No autenticado. Token JWT ausente o expirado.',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado. Permiso CONTENT_WRITE requerido.',
  })
  @ApiResponse({
    status: 404,
    description: 'Configuración de pie de página no encontrada.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async updateFooter(
    @Body() dto: UpdateFooterDto,
    @Req() req: any,
  ): Promise<FooterEnvelopeDto<FooterAdminResponseDto>> {
    const userContext = this.extractUserContext(req);
    const updated = await this.contentFooterService.updateFooter(
      dto,
      userContext,
    );
    return FooterEnvelopeDto.wrap(updated);
  }
}
