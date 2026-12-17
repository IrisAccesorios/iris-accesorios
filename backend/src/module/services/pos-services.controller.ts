import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { PosServicesService } from './services.service';
import { GetPosServicesQueryDto } from './dto/get-pos-services-query.dto';
import { CreatePosServiceDto } from './dto/create-pos-service.dto';
import { UpdatePosServiceDto } from './dto/update-pos-service.dto';
import { PosServiceResponseDto } from './dto/pos-service-response.dto';
import { SingleResponse } from '../../common/interfaces/api-response.interface';
import { PaginatedResponseDto } from '../../common/dto/paginated-response.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Permissions } from '../auth/decorators/permissions.decorator';

@ApiTags('Punto de Venta (POS) - Servicios')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pos/services')
export class PosServicesController {
  constructor(private readonly posServicesService: PosServicesService) {}

  @Get()
  @Permissions('services:read')
  @ApiOperation({
    summary:
      'Obtener catálogo de servicios activos para autocompletado y selección en Punto de Venta (POS)',
  })
  @ApiResponse({
    status: 200,
    description: 'Catálogo de servicios activos obtenido exitosamente',
    type: PaginatedResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Parámetros de consulta no válidos',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado (Token JWT no proporcionado o inválido)',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado por falta de permisos',
  })
  async findAll(
    @Query() queryDto: GetPosServicesQueryDto,
  ): Promise<PaginatedResponseDto<PosServiceResponseDto>> {
    return this.posServicesService.findAll(queryDto);
  }

  @Post()
  @Permissions('services:create')
  @ApiOperation({
    summary: 'Registrar un nuevo servicio en el catálogo del POS',
  })
  @ApiResponse({
    status: 201,
    description: 'Servicio registrado exitosamente en el catálogo',
  })
  @ApiResponse({
    status: 400,
    description: 'Datos de entrada no válidos (ej. nombre inválido)',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado (Token JWT no proporcionado o inválido)',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado por falta de permisos',
  })
  @ApiResponse({
    status: 409,
    description: 'Conflicto por nombre de servicio duplicado',
  })
  async create(
    @Body() createDto: CreatePosServiceDto,
  ): Promise<SingleResponse<PosServiceResponseDto>> {
    const service = await this.posServicesService.create(createDto);
    return { data: service };
  }

  @Patch(':id')
  @Permissions('services:update')
  @ApiOperation({
    summary:
      'Editar nombre, descripción o estado de un servicio en el catálogo',
  })
  @ApiResponse({
    status: 200,
    description: 'Servicio actualizado exitosamente',
  })
  @ApiResponse({
    status: 400,
    description: 'Datos de entrada no válidos',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado (Token JWT no proporcionado o inválido)',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado por falta de permisos',
  })
  @ApiResponse({
    status: 404,
    description: 'Servicio no encontrado',
  })
  @ApiResponse({
    status: 409,
    description: 'Conflicto por nombre de servicio duplicado',
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateDto: UpdatePosServiceDto,
  ): Promise<SingleResponse<PosServiceResponseDto>> {
    const updated = await this.posServicesService.update(id, updateDto);
    return { data: updated };
  }

  @Delete(':id')
  @Permissions('services:delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Eliminación lógica (soft delete) de un servicio en el catálogo',
  })
  @ApiResponse({
    status: 204,
    description: 'Servicio eliminado lógicamente exitosamente',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado (Token JWT no proporcionado o inválido)',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado por falta de permisos',
  })
  @ApiResponse({
    status: 404,
    description: 'Servicio no encontrado',
  })
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.posServicesService.remove(id);
  }
}
