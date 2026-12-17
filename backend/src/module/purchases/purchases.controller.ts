import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';

import { PurchasesService } from './purchases.service';
import { UpdatePurchaseMetadataDto } from './dto/update-purchase-metadata.dto';
import { CreateNewProductPurchaseDto } from './dto/create-new-product-purchase.dto';
import { CreateRestockPurchaseDto } from './dto/create-restock-purchase.dto';
import { QueryPurchaseDto } from './dto/query-purchase.dto';
import { PurchaseResponseDto } from './dto/purchase-response.dto';
import { UploadInvoiceResponseDto } from './dto/upload-invoice-response.dto';
import { ReversePurchaseDto } from './dto/reverse-purchase.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Purchases')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('purchases')
export class PurchasesController {
  constructor(private readonly purchasesService: PurchasesService) {}

  // POST /purchases/upload-invoice ─────────────────────────────────────────
  @Post('upload-invoice')
  @RequirePermissions('purchases:create')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Subir factura (PNG, JPG, PDF — máx 10 MB). Llamar antes de confirmar compra.',
  })
  @ApiResponse({ status: 201, type: UploadInvoiceResponseDto })
  @ApiResponse({ status: 400, description: 'Formato o tamaño inválido' })
  uploadInvoice(@UploadedFile() file: Express.Multer.File) {
    return this.purchasesService.uploadInvoice(file);
  }

  // POST /purchases/nuevo-producto ─────────────────────────────────────────
  @Post('new-product')
  @RequirePermissions('purchases:create')
  @ApiOperation({
    summary:
      'Confirmar compra de nuevo producto por catálogo — transacción atómica T1',
    description:
      'Crea supplier_purchase + items + inventories + inventory_details + inventory_movements con soporte de atributos por catálogo.',
  })
  @ApiBody({
    type: CreateNewProductPurchaseDto,
    examples: {
      apparel: {
        summary: 'Compra catálogo A (Indumentaria/Calzado)',
        value: {
          supplierId: 'a1b2c3d4-e5f6-4000-a000-ef1234567890',
          purchaseDate: '2026-08-16',
          productName: 'Camisa Oxford Manga Larga',
          categoryId: 1,
          brand: 'Zara',
          gender: 'MALE',
          catalogContext: 'a',
          invoiceUrl: 'https://cdn.erp.com/invoices/inv-001.pdf',
          variants: [
            { size: 'M', color: '#FFFFFF', quantity: 10, unitCost: 15.5 },
            { size: 'L', color: '#000000', quantity: 5, unitCost: 16.0 },
          ],
        },
      },
      jewelry: {
        summary: 'Compra catálogo B (Joyería/Accesorios)',
        value: {
          supplierId: 'a1b2c3d4-e5f6-4000-a000-ef1234567890',
          purchaseDate: '2026-08-16',
          productName: 'Collar de Perlas Doradas',
          categoryId: 2,
          brand: 'Iris Joyas',
          catalogContext: 'b',
          invoiceUrl: null,
          variants: [
            {
              material: 'Gold',
              colorBase: '#FFD700',
              quantity: 8,
              unitCost: 45.0,
            },
          ],
        },
      },
    },
  })
  @ApiResponse({ status: 201, type: PurchaseResponseDto })
  @ApiResponse({
    status: 404,
    description: 'Proveedor o categoría no encontrada',
  })
  @ApiResponse({ status: 409, description: 'Doble envío detectado (RN-029)' })
  @ApiResponse({
    status: 422,
    description:
      'Variantes duplicadas o atributos incompatibles con el catálogo seleccionado',
  })
  @ApiResponse({
    status: 500,
    description: 'Fallo en transacción — rollback automático',
  })
  createNuevoProducto(
    @Body() dto: CreateNewProductPurchaseDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.createNuevoProducto(dto, user.id);
  }

  // POST /purchases/reabastecimiento ───────────────────────────────────────
  @Post('replenishment')
  @RequirePermissions('purchases:create')
  @ApiOperation({
    summary: 'Confirmar reabastecimiento — transacción atómica T2',
    description:
      'Crea supplier_purchase + items, actualiza stock en inventory_details, inserta inventory_movements.',
  })
  @ApiBody({
    type: CreateRestockPurchaseDto,
    examples: {
      mixedRestock: {
        summary: 'Reabastecimiento mixto (existentes + nuevas)',
        value: {
          supplierId: 'a1b2c3d4-e5f6-4000-a000-ef1234567890',
          purchaseDate: '2026-08-16',
          inventoryId: 'b2c3d4e5-f6a7-4000-b000-0123456789ab',
          allowNewVariants: true,
          existingVariants: [
            {
              inventoryDetailId: 'c3d4e5f6-a7b8-4000-c000-123456789abc',
              quantity: 5,
              unitCost: 10.5,
            },
          ],
          newVariants: [
            {
              size: 'XL',
              color: '#000000',
              quantity: 3,
              unitCost: 12.0,
            },
          ],
        },
      },
    },
  })
  @ApiResponse({ status: 201, type: PurchaseResponseDto })
  @ApiResponse({
    status: 404,
    description: 'Inventario o detalle no encontrado',
  })
  @ApiResponse({
    status: 409,
    description: 'Detalle no pertenece al inventario / doble envío',
  })
  @ApiResponse({ status: 422, description: 'Validación de campos fallida' })
  createReabastecimiento(
    @Body() dto: CreateRestockPurchaseDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.createReabastecimiento(dto, user.id);
  }

  // GET /purchases ─────────────────────────────────────────────────────────
  @Get()
  @RequirePermissions('purchases:read')
  @ApiOperation({ summary: 'Lista paginada de compras con filtros' })
  @ApiResponse({
    status: 200,
    description: '{ data: PurchaseResponseDto[], meta }',
  })
  findAll(@Query() query: QueryPurchaseDto) {
    return this.purchasesService.findAll(query);
  }

  // GET /purchases/inventory-options ──────────────────────────────────────
  // Debe declararse antes de /purchases/:id para que Nest no interprete
  // "inventory-options" como un UUID de compra.
  @Get('inventory-options')
  @RequirePermissions('purchases:read')
  @ApiOperation({ summary: 'Opciones de inventario para reabastecimiento' })
  @ApiResponse({
    status: 200,
    description: '{ statusCode, data: RestockInventoryOption[] }',
  })
  getInventoryOptions(@Query('search') search?: string) {
    return this.purchasesService.getInventoryOptions(search);
  }

  // GET /purchases/inventory/:inventoryId/preview-restock ──────────────────
  // ⚠ DEBE ir antes de /inventory/:inventoryId para evitar conflicto de rutas
  @Get('inventory/:inventoryId/preview-restock')
  @RequirePermissions('purchases:read')
  @ApiOperation({
    summary:
      'Vista previa de inventario para pre-poblar el formulario de reabastecimiento',
  })
  @ApiResponse({ status: 200, description: '{ inventory, details[] }' })
  @ApiResponse({ status: 404, description: 'Inventario no encontrado' })
  getRestockPreview(@Param('inventoryId', ParseUUIDPipe) inventoryId: string) {
    return this.purchasesService.getRestockPreview(inventoryId);
  }

  // GET /purchases/inventory/:inventoryId ──────────────────────────────────
  @Get('inventory/:inventoryId')
  @RequirePermissions('purchases:read')
  @ApiOperation({
    summary:
      'Historial de compras de un inventario (NUEVO_PRODUCTO + REABASTECIMIENTO)',
  })
  @ApiResponse({
    status: 200,
    description: '{ data: PurchaseResponseDto[], meta }',
  })
  @ApiResponse({ status: 404, description: 'Inventario no encontrado' })
  findByInventory(
    @Param('inventoryId', ParseUUIDPipe) inventoryId: string,
    @Query() query: QueryPurchaseDto,
  ) {
    return this.purchasesService.findByInventory(inventoryId, query);
  }

  // GET /purchases/:id ─────────────────────────────────────────────────────
  @Get(':id')
  @RequirePermissions('purchases:read')
  @ApiOperation({ summary: 'Detalle de compra con todas sus variantes' })
  @ApiResponse({ status: 200, type: PurchaseResponseDto })
  @ApiResponse({ status: 404, description: 'Compra no encontrada o eliminada' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.purchasesService.findOneDto(id);
  }

  // PATCH /purchases/:id ───────────────────────────────────────────────────
  @Patch(':id')
  @RequirePermissions('purchases:update')
  @ApiOperation({
    summary: 'Editar compra — transacción atómica T4',
    description:
      'Actualiza metadatos (proveedor, fecha, producto, categoría, marca, género, factura) ' +
      'y variantes (talla, color, cantidad, costo unitario). ' +
      'Si cambia la cantidad de una variante se registra un movimiento de inventario ' +
      '(Entrada si aumenta, Ajuste si disminuye). ' +
      'Recalcula totalAmount, totalQuantity y stock del inventario. ' +
      'Requiere confirmación en el Frontend antes de enviar. ' +
      'Campos inmutables: type, reference, status, sku.',
  })
  @ApiBody({
    type: UpdatePurchaseMetadataDto,
    examples: {
      partialEditAndRetire: {
        summary: 'Edición parcial con retiro explícito y reemplazo de factura',
        value: {
          brand: 'Zara Men',
          invoiceUrl: 'https://cdn.erp.com/invoices/new-invoice.pdf',
          variants: [
            {
              id: 'c3d4e5f6-a7b8-4000-c000-123456789abc',
              quantity: 13,
              unitCost: 16.0,
            },
          ],
          removedItemIds: ['d4e5f6a7-b8c9-4000-d000-23456789abcd'],
        },
      },
      invoiceStates: {
        summary:
          'Estados de factura (omitido = conserva, string = reemplaza, null = retira)',
        value: {
          invoiceUrl: null,
        },
      },
      invalidImmutableFields: {
        summary:
          'Intento inválido de editar campos inmutables (rechazado con HTTP 400)',
        value: {
          type: 'REABASTECIMIENTO',
          reference: 'CP-9999',
          variants: [
            {
              id: 'c3d4e5f6-a7b8-4000-c000-123456789abc',
              sku: 'SKU-MODIFICADO',
            },
          ],
        },
      },
    },
  })
  @ApiResponse({ status: 200, type: PurchaseResponseDto })
  @ApiResponse({ status: 400, description: 'Payload inválido' })
  @ApiResponse({
    status: 404,
    description: 'Compra, proveedor, categoría o variante no encontrada',
  })
  @ApiResponse({
    status: 409,
    description: 'Combinación talla-color duplicada',
  })
  @ApiResponse({
    status: 422,
    description: 'Stock quedaría negativo en alguna variante',
  })
  @ApiResponse({
    status: 500,
    description: 'Fallo en transacción — rollback automático',
  })
  updatePurchase(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseMetadataDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.updatePurchase(id, dto, user.id);
  }

  // DELETE /purchases/:id ──────────────────────────────────────────────────
  // ⚠ El Tech Lead debe revisar este endpoint manualmente antes de merge
  @Delete(':id')
  @RequirePermissions('purchases:delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Soft delete de compra — transacción atómica T3',
    description:
      'Establece deleted_at en supplier_purchases. ' +
      'Por cada variante crea un inventory_movement de tipo AJUSTE con cantidad negativa ' +
      'y decrementa stock en inventory_details. ' +
      'Requiere confirmación explícita del usuario en el Frontend (modal de confirmación).',
  })
  @ApiResponse({ status: 204, description: 'Eliminada correctamente' })
  @ApiResponse({ status: 404, description: 'Compra no encontrada' })
  @ApiResponse({
    status: 422,
    description: 'Stock quedaría negativo en alguna variante',
  })
  softDelete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.softDelete(id, user.id);
  }

  @Post(':id/reverse')
  @RequirePermissions('purchases:delete', 'purchases:write')
  @ApiOperation({
    summary:
      'Reversión segura de compra (total o parcial/nota de crédito) con validación estricta de reservas y stock físico',
  })
  @ApiResponse({ status: 200, description: 'Compra revertida exitosamente' })
  @ApiResponse({ status: 404, description: 'Compra no encontrada' })
  @ApiResponse({
    status: 409,
    description:
      'Conflicto: stock físico insuficiente o comprometido en reservas activas de e-commerce / retiro',
  })
  reversePurchase(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReversePurchaseDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.purchasesService.reversePurchase(id, dto, user.id);
  }
}
