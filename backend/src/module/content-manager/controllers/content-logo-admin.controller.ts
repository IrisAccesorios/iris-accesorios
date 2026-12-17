import {
  Controller,
  Get,
  Patch,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
  Req,
  Param,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  CONTENT_READ,
  CONTENT_WRITE,
} from '../constants/content-manager.constants';
import { ContentLogoService } from '../services/content-logo.service';
import {
  ContentLogoAdminResponseDto,
  ContentLogoEnvelopeDto,
} from '../dto/content-logo-response.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';
import { LOGO_PLACEMENTS } from '../constants/content-manager.constants';
import type { LogoPlacement } from '../constants/content-manager.constants';

@ApiTags('Admin - Content Logo')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('admin/content/home/logo')
export class ContentLogoAdminController {
  constructor(private readonly contentLogoService: ContentLogoService) {}

  private extractUserContext(req: any): CurrentUserContext {
    return {
      userId: req?.user?.id || req?.user?.userId,
      email: req?.user?.email,
      ipAddress: req?.ip || req?.connection?.remoteAddress,
      userAgent: req?.headers?.['user-agent'],
      roles: req?.user?.roles,
    };
  }

  @Get('placements')
  @Permissions(CONTENT_READ)
  @RequirePermissions(CONTENT_READ)
  @ApiOperation({
    summary: 'Estado de logos independientes para ERP, header y footer',
  })
  async getPlacements() {
    const data = await Promise.all(
      LOGO_PLACEMENTS.map(async (placement) => {
        const state =
          await this.contentLogoService.getResolvedLogoConfig(placement);
        return {
          placement,
          configured: state.configured,
          fallbackFrom: state.fallbackFrom,
          logo: state.logo
            ? ContentLogoAdminResponseDto.fromEntity(state.logo)
            : null,
        };
      }),
    );
    return ContentLogoEnvelopeDto.wrap(data);
  }

  @Get(':placement')
  @Permissions(CONTENT_READ)
  @RequirePermissions(CONTENT_READ)
  @ApiOperation({
    summary: 'Consultar configuración efectiva de un logo por ubicación',
  })
  async getPlacement(@Param('placement') placement: string) {
    const state =
      await this.contentLogoService.getResolvedLogoConfig(placement);
    return ContentLogoEnvelopeDto.wrap({
      placement: state.placement,
      configured: state.configured,
      fallbackFrom: state.fallbackFrom,
      logo: state.logo
        ? ContentLogoAdminResponseDto.fromEntity(state.logo)
        : null,
    });
  }

  @Patch(':placement')
  @Permissions(CONTENT_WRITE)
  @RequirePermissions(CONTENT_WRITE)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Reemplazar solo el logo de la ubicación indicada' })
  async replacePlacement(
    @Param('placement') placement: LogoPlacement,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    const logo = await this.contentLogoService.replaceLogo(
      file,
      this.extractUserContext(req),
      placement,
    );
    return ContentLogoEnvelopeDto.wrap(
      ContentLogoAdminResponseDto.fromEntity(logo),
    );
  }

  @Get()
  @Permissions(CONTENT_READ)
  @RequirePermissions(CONTENT_READ)
  @ApiOperation({
    summary: 'Consultar configuración del logotipo vigente para administración',
  })
  @ApiResponse({
    status: 200,
    description: 'Configuración del logotipo obtenida exitosamente.',
    type: ContentLogoAdminResponseDto,
  })
  @ApiResponse({ status: 401, description: 'No autenticado.' })
  @ApiResponse({
    status: 403,
    description: 'No autorizado (falta permiso CONTENT_READ).',
  })
  @ApiResponse({
    status: 404,
    description: 'Logo no configurado en el sistema.',
  })
  @ApiResponse({ status: 500, description: 'Error interno del servidor.' })
  async getLogo() {
    const logo = await this.contentLogoService.getLogoConfig();
    return ContentLogoEnvelopeDto.wrap(
      ContentLogoAdminResponseDto.fromEntity(logo),
    );
  }

  @Patch()
  @Permissions(CONTENT_WRITE)
  @RequirePermissions(CONTENT_WRITE)
  @ApiOperation({
    summary:
      'Reemplazar atómicamente el logotipo del portal (PNG o SVG, máx. 1 MB)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    description: 'Archivo binario del nuevo logotipo (PNG o SVG, máx. 1 MB)',
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'Archivo de imagen PNG o SVG sanitizado',
        },
      },
      required: ['file'],
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Logotipo actualizado exitosamente.',
    type: ContentLogoAdminResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Archivo ausente, tamaño superior a 1 MB, formato no permitido o SVG con código malicioso detectado.',
  })
  @ApiResponse({ status: 401, description: 'No autenticado.' })
  @ApiResponse({
    status: 403,
    description: 'No autorizado (falta permiso CONTENT_WRITE).',
  })
  @ApiResponse({
    status: 500,
    description:
      'Error interno en persistencia o almacenamiento (se ejecuta compensación).',
  })
  @UseInterceptors(FileInterceptor('file'))
  async replaceLogo(
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    const userContext = this.extractUserContext(req);
    const logo = await this.contentLogoService.replaceLogo(file, userContext);
    return ContentLogoEnvelopeDto.wrap(
      ContentLogoAdminResponseDto.fromEntity(logo),
    );
  }
}
