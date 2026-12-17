import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  ParseUUIDPipe,
  UsePipes,
  ValidationPipe,
  HttpStatus,
  HttpCode,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiConsumes,
  ApiParam,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard as PermissionGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ContentServicesAdminService } from '../services/content-services-admin.service';
import { CreateServiceDto } from '../dto/create-service.dto';
import { UpdateServiceDto } from '../dto/update-service.dto';
import { ReorderServicesDto } from '../dto/reorder-services.dto';
import {
  ContentServiceResponseDto,
  ContentServiceEnvelopeDto,
} from '../dto/content-service-response.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

@ApiTags('Admin - Content Services')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('admin/content/home/services')
export class ContentServicesAdminController {
  constructor(
    private readonly contentServicesAdminService: ContentServicesAdminService,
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
  @RequirePermissions('CONTENT_READ')
  @ApiOperation({
    summary: 'Listar todos los servicios del catálogo para administración',
    description:
      'Retorna el listado completo de servicios vigentes (excluyendo soft-deleted), ordenados ascendentemente por posición ordinal.',
  })
  @ApiResponse({
    status: 200,
    description: 'Listado de servicios obtenido exitosamente.',
    type: [ContentServiceResponseDto],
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
  async findAll() {
    const services = await this.contentServicesAdminService.findAllAdmin();
    return ContentServiceEnvelopeDto.wrap(services);
  }

  @Post()
  @RequirePermissions('CONTENT_WRITE')
  @UseInterceptors(FileInterceptor('image'))
  @ApiConsumes('multipart/form-data')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Crear un nuevo servicio en el catálogo',
    description:
      'Crea un servicio en estado DRAFT o PUBLISHED. En DRAFT la imagen es opcional; en PUBLISHED es requerida junto con título y descripción no vacíos. Si la posición está ocupada, desplaza los existentes hacia adelante.',
  })
  @ApiResponse({
    status: 201,
    description: 'Servicio creado exitosamente.',
    type: ContentServiceResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Datos inválidos, error de validación en DTO, falta de imagen para PUBLISHED o archivo no conforme (tamaño > 2MB o MIME no soportado).',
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
    status: 409,
    description:
      'Conflicto de negocio: límite máximo alcanzado (máximo 6 servicios vigentes).',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor durante la transacción.',
  })
  async create(
    @Body() dto: CreateServiceDto,
    @UploadedFile() file?: Express.Multer.File,
    @Req() req?: any,
  ) {
    const userContext = this.extractUserContext(req);
    const service = await this.contentServicesAdminService.create(
      dto,
      file,
      userContext,
    );
    return ContentServiceEnvelopeDto.wrap(service);
  }

  @Patch('reorder')
  @RequirePermissions('CONTENT_WRITE')
  @ApiOperation({
    summary: 'Reordenar en lote las posiciones de los servicios vigentes',
    description:
      'Reordena atómicamente la secuencia de todos los servicios vigentes mediante Two-Phase Update bajo aislamiento SERIALIZABLE. Exige secuencia continua 1..N sin duplicados ni saltos. Lanza 409 ConflictException si el lote no coincide exactamente con los registros vigentes en la base de datos.',
  })
  @ApiResponse({
    status: 200,
    description: 'Servicios reordenados exitosamente.',
    type: [ContentServiceResponseDto],
  })
  @ApiResponse({
    status: 400,
    description:
      'Formato o secuencia inválida (IDs duplicados, huecos o fuera de rango 1..6).',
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
    status: 409,
    description:
      'Conflicto de correspondencia: el conjunto de IDs enviados no coincide exactamente con los servicios vigentes en BD.',
  })
  @ApiResponse({
    status: 500,
    description:
      'Error interno en el servidor durante el reordenamiento transaccional.',
  })
  async reorder(@Body() dto: ReorderServicesDto, @Req() req: any) {
    const userContext = this.extractUserContext(req);
    const reordered = await this.contentServicesAdminService.reorderServices(
      dto,
      userContext,
    );
    return ContentServiceEnvelopeDto.wrap(reordered);
  }

  @Patch(':id')
  @RequirePermissions('CONTENT_WRITE')
  @UseInterceptors(FileInterceptor('image'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Actualizar parcialmente un servicio existente',
    description:
      'Permite actualizar título, descripción, estado, reordenar posición ordinal y reemplazar o desvincular la imagen adjunta. Regla de publicación condicional: para transicionar a PUBLISHED se exige título, descripción e imagen. Si se envía removeImage=true sobre un servicio PUBLISHED sin especificar status, se demueve automáticamente a DRAFT dentro de la transacción. Si se envía archivo e indicador removeImage=true simultáneamente, se rechaza con 400.',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    format: 'uuid',
    description: 'UUID del servicio a modificar',
  })
  @ApiResponse({
    status: 200,
    description: 'Servicio actualizado exitosamente.',
    type: ContentServiceResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'UUID inválido, datos malformados, conflicto multipart (enviar archivo y removeImage simultáneamente) o intento de publicar sin imagen.',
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
    description: 'Servicio no encontrado con el ID especificado.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateServiceDto,
    @UploadedFile() file?: Express.Multer.File,
    @Req() req?: any,
  ) {
    if (
      dto.removeImage === true &&
      file &&
      file.buffer &&
      file.buffer.length > 0
    ) {
      throw new BadRequestException(
        'No se puede enviar un archivo de imagen y solicitar su remoción al mismo tiempo',
      );
    }

    const userContext = this.extractUserContext(req);
    const updated = await this.contentServicesAdminService.update(
      id,
      dto,
      file,
      userContext,
    );
    return ContentServiceEnvelopeDto.wrap(updated);
  }

  @Delete(':id')
  @RequirePermissions('CONTENT_DELETE')
  @ApiOperation({
    summary: 'Eliminar lógicamente un servicio y compactar secuencia',
    description:
      'Aplica soft-delete (deletedAt = NOW()) manteniendo intacto el asset multimedia y recompacta atómicamente la secuencia de los servicios restantes a 1..N.',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    format: 'uuid',
    description: 'UUID del servicio a eliminar',
  })
  @ApiResponse({
    status: 200,
    description: 'Servicio eliminado y posiciones recompactadas exitosamente.',
  })
  @ApiResponse({
    status: 400,
    description: 'UUID inválido.',
  })
  @ApiResponse({
    status: 401,
    description: 'No autenticado. Token JWT ausente o inválido.',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado. Permiso CONTENT_DELETE requerido.',
  })
  @ApiResponse({
    status: 404,
    description: 'Servicio no encontrado con el ID especificado.',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async delete(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req?: any,
  ) {
    const userContext = this.extractUserContext(req);
    const result = await this.contentServicesAdminService.delete(
      id,
      userContext,
    );
    return ContentServiceEnvelopeDto.wrap(result);
  }
}
