import {
  Controller,
  Get,
  Patch,
  Post,
  Param,
  Body,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiConsumes,
  ApiParam,
  ApiBody,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard as PermissionGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  CONTENT_READ,
  CONTENT_WRITE,
  CONTENT_PUBLISH,
} from '../constants/content-manager.constants';
import { AboutUsBlockType } from '../enums/about-us.enum';
import { ContentAboutUsAdminService } from '../services/content-about-us-admin.service';
import { UpdateAboutUsBlockDto } from '../dto/update-about-us-block.dto';
import { ParseAboutUsBlockTypePipe } from '../pipes/parse-about-us-block-type.pipe';
import {
  AboutUsAdminResponseDto,
  AboutUsBlockAdminResponseDto,
  AboutUsEnvelopeDto,
} from '../dto/about-us-admin-response.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

@ApiTags('Admin - Content About Us')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('admin/content/about-us')
export class ContentAboutUsAdminController {
  constructor(
    private readonly aboutUsAdminService: ContentAboutUsAdminService,
  ) {}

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
  @RequirePermissions(CONTENT_READ)
  @ApiOperation({
    summary: 'Consultar configuración de Sobre Nosotros y sus 3 bloques',
    description:
      'Retorna la configuración singleton de Sobre Nosotros y sus 3 bloques (HISTORY, MISSION y VISION) exponiendo de manera diferenciada los snapshots de borrador y publicado.',
  })
  @ApiResponse({
    status: 200,
    description: 'Configuración de Sobre Nosotros obtenida exitosamente.',
    type: AboutUsAdminResponseDto,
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
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getPage() {
    const page = await this.aboutUsAdminService.getAdminPage();
    return AboutUsEnvelopeDto.wrap(page);
  }

  @Patch('blocks/:type')
  @RequirePermissions(CONTENT_WRITE)
  @UseInterceptors(FileInterceptor('image'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Actualizar borrador e imagen de un bloque de Sobre Nosotros',
    description:
      'Actualiza parcialmente el snapshot de borrador (draftText e imagen) de uno de los 3 bloques predefinidos (HISTORY, MISSION, VISION). Los campos publicados se mantienen estrictamente inalterados.',
  })
  @ApiParam({
    name: 'type',
    enum: AboutUsBlockType,
    description: 'Tipo de bloque a modificar: HISTORY, MISSION o VISION',
    example: AboutUsBlockType.HISTORY,
  })
  @ApiBody({
    description:
      'Datos del borrador del bloque con archivo de imagen opcional y bandera de remoción',
    schema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          maxLength: 10000,
          description: 'Texto descriptivo para el borrador del bloque',
          example: 'Nuestra historia comenzó en el año 2010...',
        },
        removeImage: {
          type: 'boolean',
          description:
            'Bandera para desvincular la imagen del borrador sin reemplazarla',
          example: false,
        },
        image: {
          type: 'string',
          format: 'binary',
          description:
            'Archivo binario de imagen (JPEG, PNG o WebP, máx. 5 MB)',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Borrador del bloque actualizado exitosamente.',
    type: AboutUsBlockAdminResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Parámetro de ruta inválido, validación de DTO fallida o conflicto multipart (archivo adjunto + removeImage=true).',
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
    description: 'Bloque o página no encontrada.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor durante la transacción.',
  })
  async updateBlockDraft(
    @Param('type', ParseAboutUsBlockTypePipe) type: AboutUsBlockType,
    @Body() dto: UpdateAboutUsBlockDto,
    @UploadedFile() file?: Express.Multer.File,
    @Req() req?: any,
  ) {
    const userContext = this.extractUserContext(req);
    const updatedBlock = await this.aboutUsAdminService.updateBlockDraft(
      type,
      dto,
      file,
      userContext,
    );
    return AboutUsEnvelopeDto.wrap(updatedBlock);
  }

  @Post('publish')
  @RequirePermissions(CONTENT_PUBLISH)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Publicar atómicamente la página de Sobre Nosotros',
    description:
      'Requiere permiso CONTENT_PUBLISH. Promueve atómicamente los borradores de los 3 bloques (HISTORY, MISSION, VISION) a snapshot publicado bajo bloqueo pesimista. Regla Todo o Nada.',
  })
  @ApiResponse({
    status: 200,
    description: 'Página de Sobre Nosotros publicada exitosamente.',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              example: 'Página de Sobre Nosotros publicada exitosamente',
            },
          },
        },
        timestamp: { type: 'string', example: '2026-09-24T18:00:00.000Z' },
      },
    },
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
    description: 'Página de Sobre Nosotros no encontrada.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Conflicto: Inconsistencia estructural o falta de texto o imagen de borrador válida en algún bloque para publicar.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor durante la publicación.',
  })
  async publish(@Req() req?: any) {
    const userContext = this.extractUserContext(req);
    await this.aboutUsAdminService.publishAboutUs(userContext);
    return AboutUsEnvelopeDto.wrap({
      message: 'Página de Sobre Nosotros publicada exitosamente',
    });
  }
}
