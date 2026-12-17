import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  ParseUUIDPipe,
  UsePipes,
  ValidationPipe,
  HttpStatus,
  HttpCode,
  Req,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiConsumes,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  CONTENT_READ,
  CONTENT_WRITE,
  CONTENT_DELETE,
} from '../constants/content-manager.constants';
import { HeroBannerAdminService } from '../services/hero-banner-admin.service';
import { HeroBannerService } from '../services/hero-banner.service';
import { CreateHeroBannerDto } from '../dto/create-hero-banner.dto';
import { UpdateHeroBannerDto } from '../dto/update-hero-banner.dto';
import { ReorderHeroBannersDto } from '../dto/reorder-hero-banners.dto';
import {
  HeroBannerResponseDto,
  HeroBannerEnvelopeDto,
} from '../dto/hero-banner-response.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

@ApiTags('Admin - Content Hero Banner')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('admin/content/home/hero-banners')
export class HeroBannerAdminController {
  constructor(
    private readonly heroBannerAdminService: HeroBannerAdminService,
    private readonly heroBannerService: HeroBannerService,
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

  @Post()
  @Permissions(CONTENT_WRITE)
  @RequirePermissions(CONTENT_WRITE)
  @ApiOperation({ summary: 'Crear un nuevo Hero Banner con imagen y posición' })
  @ApiConsumes('multipart/form-data')
  @ApiResponse({ status: 201, description: 'Hero banner creado exitosamente.' })
  @ApiResponse({
    status: 400,
    description: 'Archivo inválido o datos malformados.',
  })
  @ApiResponse({ status: 401, description: 'No autenticado.' })
  @ApiResponse({
    status: 403,
    description: 'No autorizado (falta permiso CONTENT_WRITE).',
  })
  @ApiResponse({ status: 409, description: 'Límite de 3 banners alcanzado.' })
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'file', maxCount: 1 },
      { name: 'mobileFile', maxCount: 1 },
    ]),
  )
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: CreateHeroBannerDto,
    @UploadedFiles()
    files:
      | { file?: Express.Multer.File[]; mobileFile?: Express.Multer.File[] }
      | Express.Multer.File,
    @Req() req: any,
  ) {
    const userContext = this.extractUserContext(req);
    const desktopFile = files && 'buffer' in files ? files : files?.file?.[0];
    const mobileFile =
      files && 'buffer' in files ? undefined : files?.mobileFile?.[0];
    const banner = mobileFile
      ? await this.heroBannerAdminService.create(
          dto,
          desktopFile!,
          userContext,
          mobileFile,
        )
      : await this.heroBannerAdminService.create(
          dto,
          desktopFile!,
          userContext,
        );
    return HeroBannerEnvelopeDto.wrap(banner);
  }

  @Get()
  @Permissions(CONTENT_READ)
  @RequirePermissions(CONTENT_READ)
  @ApiOperation({
    summary: 'Listar todos los hero banners para administración',
  })
  @ApiResponse({
    status: 200,
    description: 'Listado de hero banners obtenido.',
  })
  @ApiResponse({ status: 401, description: 'No autenticado.' })
  @ApiResponse({
    status: 403,
    description: 'No autorizado (falta permiso CONTENT_READ).',
  })
  async findAll() {
    const banners = await this.heroBannerAdminService.findAllAdmin();
    return HeroBannerEnvelopeDto.wrap(banners);
  }

  @Patch('reorder')
  @Permissions(CONTENT_WRITE)
  @RequirePermissions(CONTENT_WRITE)
  @ApiOperation({
    summary: 'Reordenar en lote las posiciones de los hero banners vigentes',
  })
  @ApiResponse({
    status: 200,
    description: 'Hero banners reordenados exitosamente.',
    type: [HeroBannerResponseDto],
  })
  @ApiResponse({
    status: 400,
    description:
      'Formato o secuencia inválida (IDs duplicados, huecos o fuera de rango).',
  })
  @ApiResponse({ status: 401, description: 'No autenticado.' })
  @ApiResponse({
    status: 403,
    description: 'No autorizado (falta permiso CONTENT_WRITE).',
  })
  @ApiResponse({
    status: 409,
    description:
      'Conjunto incompleto o IDs discordantes con los banners vigentes en la BD.',
  })
  async reorder(@Body() dto: ReorderHeroBannersDto, @Req() req: any) {
    const userContext = this.extractUserContext(req);
    const banners = await this.heroBannerService.reorderHeroBanners(
      dto,
      userContext,
    );
    return HeroBannerEnvelopeDto.wrap(banners);
  }

  @Get(':id')
  @Permissions(CONTENT_READ)
  @RequirePermissions(CONTENT_READ)
  @ApiOperation({ summary: 'Obtener detalle de un hero banner por ID' })
  @ApiResponse({ status: 200, description: 'Detalle del banner.' })
  @ApiResponse({ status: 400, description: 'UUID inválido.' })
  @ApiResponse({ status: 401, description: 'No autenticado.' })
  @ApiResponse({
    status: 403,
    description: 'No autorizado (falta permiso CONTENT_READ).',
  })
  @ApiResponse({ status: 404, description: 'Hero banner no encontrado.' })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    const banner = await this.heroBannerAdminService.findById(id);
    return HeroBannerEnvelopeDto.wrap(banner);
  }

  @Patch(':id')
  @Permissions(CONTENT_WRITE)
  @RequirePermissions(CONTENT_WRITE)
  @ApiOperation({ summary: 'Actualizar parcialmente un hero banner' })
  @ApiConsumes('multipart/form-data')
  @ApiResponse({
    status: 200,
    description: 'Hero banner actualizado exitosamente.',
  })
  @ApiResponse({ status: 400, description: 'Datos o archivo inválido.' })
  @ApiResponse({ status: 401, description: 'No autenticado.' })
  @ApiResponse({
    status: 403,
    description: 'No autorizado (falta permiso CONTENT_WRITE).',
  })
  @ApiResponse({ status: 404, description: 'Hero banner no encontrado.' })
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'file', maxCount: 1 },
      { name: 'mobileFile', maxCount: 1 },
    ]),
  )
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateHeroBannerDto,
    @UploadedFiles()
    files?:
      | { file?: Express.Multer.File[]; mobileFile?: Express.Multer.File[] }
      | Express.Multer.File,
    @Req() req?: any,
  ) {
    const userContext = this.extractUserContext(req);
    const desktopFile = files && 'buffer' in files ? files : files?.file?.[0];
    const mobileFile =
      files && 'buffer' in files ? undefined : files?.mobileFile?.[0];
    const banner = mobileFile
      ? await this.heroBannerAdminService.update(
          id,
          dto,
          desktopFile,
          userContext,
          mobileFile,
        )
      : await this.heroBannerAdminService.update(
          id,
          dto,
          desktopFile,
          userContext,
        );
    return HeroBannerEnvelopeDto.wrap(banner);
  }

  @Delete(':id')
  @Permissions(CONTENT_DELETE)
  @RequirePermissions(CONTENT_DELETE)
  @ApiOperation({
    summary: 'Eliminar lógicamente un hero banner y recompactar posiciones',
  })
  @ApiResponse({
    status: 200,
    description:
      'Hero banner eliminado y posiciones recompactadas exitosamente.',
  })
  @ApiResponse({
    status: 400,
    description: 'UUID inválido.',
  })
  @ApiResponse({ status: 401, description: 'No autenticado.' })
  @ApiResponse({
    status: 403,
    description: 'No autorizado (falta permiso CONTENT_DELETE).',
  })
  @ApiResponse({
    status: 404,
    description: 'Hero banner no encontrado.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Conflicto por cardinalidad mínima: el portal debe mantener al menos un banner vigente.',
  })
  async remove(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: any,
  ) {
    const userContext = this.extractUserContext(req);
    const result = await this.heroBannerService.deleteHeroBanner(
      id,
      userContext,
    );
    return HeroBannerEnvelopeDto.wrap(result);
  }
}
