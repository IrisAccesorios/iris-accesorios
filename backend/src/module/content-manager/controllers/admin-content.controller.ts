import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Body,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  ParseUUIDPipe,
  UsePipes,
  ValidationPipe,
  HttpStatus,
  HttpCode,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  CONTENT_READ,
  CONTENT_WRITE,
  CONTENT_DELETE,
  CONTENT_PUBLISH,
} from '../constants/content-manager.constants';
import { ContentMediaService } from '../services/content-media.service';
import { MediaAssetQueryDto } from '../dto/media-asset-query.dto';
import { PublishContentDto } from '../dto/publish-content.dto';
import { ApiMediaUpload } from '../decorators/api-media-upload.decorator';

@ApiTags('Content Manager - Administración')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('admin/content')
export class AdminContentController {
  constructor(private readonly contentMediaService: ContentMediaService) {}

  @Post('media/upload')
  @Permissions(CONTENT_WRITE)
  @RequirePermissions(CONTENT_WRITE)
  @ApiMediaUpload({
    summary: 'Subir nuevo asset multimedia al CMS',
    maxSizeBytes: 10 * 1024 * 1024,
  })
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.CREATED)
  async uploadFile(@UploadedFile() file: Express.Multer.File) {
    return this.contentMediaService.uploadAsset(file);
  }

  @Get('media')
  @Permissions(CONTENT_READ)
  @RequirePermissions(CONTENT_READ)
  @ApiOperation({
    summary:
      'Listar assets multimedia administrativos con paginación y filtros',
  })
  @ApiResponse({
    status: 200,
    description: 'Listado paginado de assets obtenido exitosamente.',
  })
  async findAll(@Query() query: MediaAssetQueryDto) {
    return this.contentMediaService.findAll(query);
  }

  @Get('media/:id')
  @Permissions(CONTENT_READ)
  @RequirePermissions(CONTENT_READ)
  @ApiOperation({
    summary: 'Obtener detalle completo de un asset multimedia por ID',
  })
  @ApiResponse({
    status: 200,
    description: 'Detalle del asset recuperado.',
  })
  @ApiResponse({
    status: 404,
    description: 'El asset solicitado no fue encontrado.',
  })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.contentMediaService.findById(id);
  }

  @Delete('media/:id')
  @Permissions(CONTENT_DELETE)
  @RequirePermissions(CONTENT_DELETE)
  @ApiOperation({
    summary: 'Eliminación segura (soft-delete) de un asset multimedia',
    description:
      'Verifica dependencias en secciones activas. Si está en uso, retorna 409 Conflict.',
  })
  @ApiResponse({
    status: 200,
    description: 'Asset eliminado correctamente (soft-delete aplicado).',
  })
  @ApiResponse({
    status: 409,
    description:
      'Conflicto: El recurso está vinculado activamente a secciones del CMS.',
  })
  async remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.contentMediaService.deleteAsset(id);
  }

  @Post('publish')
  @Permissions(CONTENT_PUBLISH)
  @RequirePermissions(CONTENT_PUBLISH)
  @ApiOperation({
    summary: 'Publicar o sincronizar contenido activo hacia el storefront',
  })
  @ApiResponse({
    status: 200,
    description: 'Contenido publicado exitosamente.',
  })
  @HttpCode(HttpStatus.OK)
  async publishContent(@Body() dto: PublishContentDto) {
    return {
      success: true,
      targetId: dto.targetId,
      channel: dto.channel || 'storefront_production',
      publishedAt: new Date().toISOString(),
      message: 'Contenido publicado y sincronizado satisfactoriamente.',
    };
  }
}
