// backend\src\inventory\inventory.controller.ts

import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  Res,
} from '@nestjs/common';
import {
  ReconcileInventoryDto,
  RepairReconciliationDto,
} from './dto/reconcile-inventory.dto';
import { InventoryReconciliationService } from './services/inventory-reconciliation.service';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiQuery,
  ApiParam,
  ApiHeader,
} from '@nestjs/swagger';
import { InventoryService } from './inventory.service';
import { InventoryQueryDto } from './dto/inventory-query.dto';
import { PaginatedInventoryResponseDto } from './dto/paginated-inventory-response.dto';
import { LowStockResponseDto } from './dto/low-stock-response.dto';
import { InventoryWithDetailsResponseDto } from './dto/inventory-with-details-response.dto';
import { InventoryDetailDto } from './dto/inventory-detail.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { QueryMovementsDto } from './dto/query-inventory.dto';
import { PaginatedMovementsResponseDto } from './dto/paginated-movements-response.dto';
import { AdjustInventoryDto } from './dto/adjust-inventory.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

// RN-I-001: Operaciones públicas restringidas a solo lectura (GET)
// RN-I-007: Campos no modificables públicamente (brand, category_id, supplier_id)
@ApiTags('Inventory')
@ApiBearerAuth('access-token')
@ApiHeader({
  name: 'Authorization',
  description: 'JWT Bearer token',
})
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly reconciliationService: InventoryReconciliationService,
  ) {}

  @Get()
  @RequirePermissions('inventory:read')
  @ApiOperation({
    summary:
      'Listado paginado y búsqueda de inventarios con banderas de publicación (isPublished, canPublish, catalogProductId)',
  })
  @ApiResponse({
    status: 200,
    type: PaginatedInventoryResponseDto,
    description:
      'Listado paginado de inventarios incluyendo estado de publicación en catálogo',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Permisos insuficientes',
  })
  findAll(
    @Query() query: InventoryQueryDto,
  ): Promise<PaginatedInventoryResponseDto> {
    return this.inventoryService.findAll(query);
  }

  @Get('low-stock')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'Listado de productos con stock bajo' })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiResponse({
    status: 200,
    type: [LowStockResponseDto],
    description: 'Listado de productos con stock bajo',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Permisos insuficientes',
  })
  @ApiResponse({ status: 404, description: 'No encontrado' })
  findLowStock(@Query('page') page?: number, @Query('limit') limit?: number) {
    return this.inventoryService.findLowStock(
      page ? Number(page) : undefined,
      limit ? Number(limit) : undefined,
    );
  }

  @Get('movements')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'Historial paginado de movimientos de inventario' })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description: 'Búsqueda por nombre del producto',
  })
  @ApiQuery({
    name: 'dateFrom',
    required: false,
    type: String,
    description: 'Fecha inicial del movimiento (ISO 8601 o YYYY-MM-DD)',
  })
  @ApiQuery({
    name: 'dateTo',
    required: false,
    type: String,
    description: 'Fecha final del movimiento (ISO 8601 o YYYY-MM-DD)',
  })
  @ApiQuery({
    name: 'channel',
    required: false,
    enum: ['TIENDA_FISICA', 'ECOMMERCE'],
    description: 'Canal de origen del movimiento',
  })
  @ApiQuery({
    name: 'responsibleUserId',
    required: false,
    type: String,
    description: 'ID del usuario responsable (UUID)',
  })
  @ApiQuery({
    name: 'productId',
    required: false,
    type: String,
    description: 'ID del producto (UUID)',
  })
  @ApiQuery({
    name: 'inventoryDetailId',
    required: false,
    type: String,
    description: 'ID de la variante (UUID)',
  })
  @ApiQuery({
    name: 'type',
    required: false,
    type: String,
    description: 'Tipo de movimiento',
    example: 'Entrada',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiResponse({
    status: 200,
    type: PaginatedMovementsResponseDto,
    description: 'Movimientos obtenidos exitosamente',
  })
  @ApiResponse({
    status: 400,
    description: 'Solicitud inválida (ej. dateFrom posterior a dateTo)',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Permisos insuficientes',
  })
  findMovements(
    @Query() query: QueryMovementsDto,
  ): Promise<PaginatedMovementsResponseDto> {
    return this.inventoryService.findMovements(query);
  }

  @Get(':id')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'Detalle de un inventario con variantes' })
  @ApiParam({
    name: 'id',
    type: 'string',
    format: 'uuid',
  })
  @ApiResponse({
    status: 200,
    type: InventoryWithDetailsResponseDto,
    description: 'Inventario con variantes obtenido exitosamente',
  })
  @ApiResponse({ status: 404, description: 'Inventario no encontrado' })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Permisos insuficientes',
  })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InventoryWithDetailsResponseDto> {
    return this.inventoryService.findOne(id);
  }

  // RN-I-010: Detalles para Reabastecimiento
  @Get(':id/details')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'Listado de variantes de un inventario' })
  @ApiParam({
    name: 'id',
    type: 'string',
    format: 'uuid',
  })
  @ApiResponse({
    status: 200,
    type: [InventoryDetailDto],
    description: 'Listado de variantes obtenido exitosamente',
  })
  @ApiResponse({ status: 404, description: 'Inventario no encontrado' })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Permisos insuficientes',
  })
  findDetails(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InventoryDetailDto[]> {
    return this.inventoryService.findDetails(id);
  }
  @Post('adjust')
  @RequirePermissions('inventory:adjust', 'inventory:write')
  @ApiOperation({
    summary:
      'Ajuste manual de existencias con aislamiento por sucursal, motivos catalogados obligatorios y auditoría inmutable',
  })
  @ApiResponse({
    status: 201,
    description:
      'Ajuste de inventario aplicado o registrado exitosamente (APPLIED o PENDING_APPROVAL)',
  })
  @ApiResponse({
    status: 400,
    description:
      'Solicitud inválida (motivo faltante, nota no válida, cantidad cero)',
  })
  @ApiResponse({
    status: 403,
    description:
      'Prohibido: Intento de ajuste cruzado en sucursal no asignada al usuario',
  })
  @ApiResponse({
    status: 404,
    description: 'Variante de inventario o producto no encontrado',
  })
  @ApiResponse({
    status: 409,
    description:
      'Conflicto: Ajuste negativo invade existencias comprometidas en reservas activas',
  })
  adjustStock(@Body() dto: AdjustInventoryDto, @CurrentUser() user: any) {
    return this.inventoryService.adjustInventory(dto, user);
  }

  @Get('reconciliation')
  @RequirePermissions('inventory:reconcile', 'inventory:read')
  @ApiOperation({
    summary:
      'Diagnóstico de reconciliación contable entre existencias físicas y ledger inmutable (dry-run por defecto)',
  })
  async reconcileInventory(
    @Query() query: ReconcileInventoryDto,
    @Res({ passthrough: true }) res: any,
  ) {
    const report =
      await this.reconciliationService.diagnoseDiscrepancies(query);
    if (query.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="inventory-reconciliation-report.csv"',
      );
      return report.csv;
    }
    return report;
  }

  @Post('reconciliation/repair')
  @RequirePermissions('inventory:reconcile', 'inventory:write')
  @ApiOperation({
    summary:
      'Reparación transaccional e inmutable de discrepancias de inventario mediante movimientos compensatorios auditados',
  })
  repairDiscrepancies(
    @Body() dto: RepairReconciliationDto,
    @CurrentUser() user: any,
  ) {
    return this.reconciliationService.repairDiscrepancies(dto, user);
  }
}
