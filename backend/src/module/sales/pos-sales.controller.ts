import {
  Controller,
  Post,
  Body,
  Headers,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiHeader,
} from '@nestjs/swagger';
import { PosSalesService } from './sales.service';
import { CreatePosSaleDto } from './dto/create-pos-sale.dto';
import { PosCheckoutDto } from './dto/pos-checkout.dto';
import { PosSaleResponseDto } from './dto/pos-sale-response.dto';
import { PosCheckoutResponseDto } from './dto/pos-checkout-response.dto';
import { SingleResponse } from '../../common/interfaces/api-response.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import {
  Permissions,
  RequireAnyPermission,
} from '../auth/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Punto de Venta (POS) - Ventas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pos/sales')
export class PosSalesController {
  constructor(private readonly posSalesService: PosSalesService) {}

  // Endpoint compartido POS / Ventas: accion autorizada por modulo pos o sales
  @Post()
  @RequireAnyPermission('sales:create', 'pos:checkout')
  @ApiOperation({
    summary:
      'Procesar transacción de venta en POS con ticket mixto (productos y servicios), consolidación de ítems, descuentos autorizados y cliente opcional',
  })
  @ApiResponse({
    status: 201,
    description:
      'Venta procesada exitosamente con snapshots inmutables y totales calculados',
  })
  @ApiResponse({
    status: 400,
    description:
      'Datos de entrada no válidos, malformados o porcentaje de descuento fuera de rango',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado (Token JWT no proporcionado o inválido)',
  })
  @ApiResponse({
    status: 403,
    description:
      'Acceso denegado (falta de permiso para crear ventas o aplicar descuentos)',
  })
  @ApiResponse({
    status: 404,
    description: 'Cliente o servicio no encontrado en catálogo',
  })
  @ApiResponse({
    status: 409,
    description: 'Conflicto por stock insuficiente en líneas de productos',
  })
  @ApiResponse({
    status: 422,
    description:
      'Entidad no procesable (ej. cliente inactivo o servicio inactivo/descontinuado)',
  })
  async create(
    @Body() dto: CreatePosSaleDto,
    @CurrentUser() user: any,
  ): Promise<SingleResponse<PosSaleResponseDto>> {
    const userId = user?.id ?? user?.userId ?? undefined;
    const userRoles = user?.roles || (user?.rol ? [user.rol] : []);
    const isAdmin = userRoles.some(
      (r: any) =>
        r === 'ADMIN' ||
        r === 'SUPERADMIN' ||
        r?.name === 'ADMIN' ||
        r?.name === 'SUPERADMIN',
    );
    const permissions: string[] = isAdmin
      ? Array.from(new Set([...(user?.permissions || []), '*']))
      : user?.permissions || [];
    const sale = await this.posSalesService.createSale(
      dto,
      userId,
      permissions,
    );
    return { data: sale };
  }

  // Endpoint compartido POS / Ventas: accion autorizada por modulo pos o sales
  @Post('checkout')
  @RequireAnyPermission('sales:create', 'pos:checkout')
  @ApiOperation({
    summary:
      'Orquestar checkout completo en Punto de Venta (POS) con ticket mixto, validación estricta de pago/efectivo, desglose tributario e idempotencia',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Clave de idempotencia estándar para garantizar ejecución atómica del checkout POS',
  })
  @ApiHeader({
    name: 'X-Idempotency-Key',
    required: false,
    description:
      'Cabecera alternativa de idempotencia equivalente a Idempotency-Key',
  })
  @ApiResponse({
    status: 201,
    description:
      'Checkout procesado exitosamente con cálculo de cambio/vuelto y resumen fiscal',
    type: PosCheckoutResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'VALIDATION_ERROR: payload inválido, campos prohibidos, coerción rechazada o faltante de amountReceived en CASH',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado (Token JWT no proporcionado o inválido)',
  })
  @ApiResponse({
    status: 403,
    description:
      'Acceso denegado (requiere sales:create o pos:checkout, y pos.discounts.apply para descuentos)',
  })
  @ApiResponse({
    status: 409,
    description:
      'Conflicto por stock insuficiente o conflicto/procesamiento concurrente de Idempotency-Key',
  })
  @ApiResponse({
    status: 422,
    description:
      'Entidad no procesable (INSUFFICIENT_PAYMENT con total definitivo, total <= 0 o cliente/servicio inactivo)',
  })
  async checkout(
    @Body() dto: PosCheckoutDto,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Headers('x-idempotency-key') xIdempotencyKeyHeader: string | undefined,
    @CurrentUser() user: any,
  ): Promise<SingleResponse<PosCheckoutResponseDto>> {
    const primaryKey = idempotencyKeyHeader?.trim();
    const aliasKey = xIdempotencyKeyHeader?.trim();
    if (
      idempotencyKeyHeader !== undefined &&
      xIdempotencyKeyHeader !== undefined &&
      (primaryKey ?? '').toLowerCase() !== (aliasKey ?? '').toLowerCase()
    ) {
      throw new BadRequestException({
        code: 'CONFLICTING_IDEMPOTENCY_HEADERS',
        message:
          'Las cabeceras Idempotency-Key y X-Idempotency-Key contienen valores contradictorios',
      });
    }
    const idempotencyKey =
      idempotencyKeyHeader !== undefined
        ? idempotencyKeyHeader
        : xIdempotencyKeyHeader;
    const userId = user?.id ?? user?.userId ?? undefined;
    const userRoles = user?.roles || (user?.rol ? [user.rol] : []);
    const isAdmin = userRoles.some(
      (r: any) =>
        r === 'ADMIN' ||
        r === 'SUPERADMIN' ||
        r?.name === 'ADMIN' ||
        r?.name === 'SUPERADMIN',
    );
    const permissions: string[] = isAdmin
      ? Array.from(new Set([...(user?.permissions || []), '*']))
      : user?.permissions || [];
    const checkoutResult = await this.posSalesService.processCheckout(
      dto,
      userId,
      permissions,
      idempotencyKey,
    );
    return { data: checkoutResult };
  }
}
