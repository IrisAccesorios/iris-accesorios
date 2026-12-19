import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Req,
  Headers,
  BadRequestException,
  UseGuards,
  ParseUUIDPipe,
  Optional,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiHeader,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { CheckoutDto } from './dto/checkout.dto';
import { CheckoutResponseDto } from './dto/checkout-response.dto';
import { OptionalCustomerJwtAuthGuard } from '../customers/guards/optional-customer-jwt-auth.guard';
import { OrderStatusAuthGuard } from './guards/order-status-auth.guard';
import { OrderErrorResponseDto } from './dto/order-error-response.dto';
import {
  OrderReceiptMetadataDto,
  WompiOrderReceiptService,
} from '../payments/wompi/services/wompi-order-receipt.service';

@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    @Optional()
    private readonly wompiOrderReceiptService?: WompiOrderReceiptService,
  ) {}

  @UseGuards(OptionalCustomerJwtAuthGuard)
  @Post('checkout')
  @ApiOperation({
    summary: 'Procesar el checkout definitivo de una orden',
    description:
      'Crea la orden de compra y el pago en estado inicial pendiente, reservando stock de forma atómica e idempotente. Soporta origen CART y BUY_NOW con PaymentMethod.WOMPI (sin datos de tarjeta/PAN/CVV) o PAY_AT_STORE según política. Para WOMPI devuelve paymentStatus=PENDING y entrega paymentUrl HTTPS únicamente cuando attemptStatus=ACTIVE; si attemptStatus es CREATING o UNKNOWN (pendingExternalSync=true), paymentUrl es null y Frontend debe consultar el estado real de la orden sin repetir POST /orders/checkout ni confiar en query params de redirección como confirmación final.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description:
      'UUID v4 único para evitar duplicación de transacciones en escenarios de reintento o doble clic.',
  })
  @ApiHeader({
    name: 'X-Cart-Token',
    required: false,
    description: 'Token del carrito para completar el checkout como invitado',
  })
  @ApiResponse({
    status: 201,
    type: CheckoutResponseDto,
    description:
      'Orden y pago creados exitosamente (paymentStatus=PENDING en WOMPI; paymentUrl solo en attemptStatus=ACTIVE)',
  })
  @ApiResponse({
    status: 400,
    type: OrderErrorResponseDto,
    description:
      'Error por clave de idempotencia ausente/inválida, datos de tarjeta prohibidos (CARD_DATA_NOT_ALLOWED), método histórico rechazado (HISTORICAL_PAYMENT_METHOD_DEPRECATED), teléfono inválido (INVALID_CONTACT_PHONE), datos de entrega incompletos o combinación inválida de pago y entrega',
  })
  @ApiResponse({
    status: 401,
    type: OrderErrorResponseDto,
    description: 'No autorizado / token de acceso inválido',
  })
  @ApiResponse({
    status: 403,
    type: OrderErrorResponseDto,
    description: 'Acceso prohibido al recurso o mismatch de cliente',
  })
  @ApiResponse({
    status: 409,
    type: OrderErrorResponseDto,
    description:
      'Conflicto de inventario, enlace expirado o concurrencia (STOCK_CONFLICT, PRICE_CHANGED, IDEMPOTENCY_KEY_REUSED, PAYMENT_LINK_EXPIRED)',
  })
  @ApiResponse({
    status: 422,
    type: OrderErrorResponseDto,
    description:
      'Pago rechazado por la pasarela (PAYMENT_FAILED) o sucursal no habilitada para retiro',
  })
  @ApiResponse({
    status: 503,
    type: OrderErrorResponseDto,
    description:
      'Proveedor de pagos temporalmente no disponible (PAYMENT_PROVIDER_UNAVAILABLE); consultar estado del pedido o reintentar según política',
  })
  async checkout(
    @Body() checkoutDto: CheckoutDto,
    @Req() req: any,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-cart-token') xCartToken?: string,
  ) {
    if (!idempotencyKey) {
      throw new BadRequestException({
        message: 'El header Idempotency-Key es requerido',
        code: 'MISSING_IDEMPOTENCY_KEY',
      });
    }
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(idempotencyKey)) {
      throw new BadRequestException({
        message: 'El header Idempotency-Key debe ser un UUID v4 válido',
        code: 'INVALID_IDEMPOTENCY_KEY',
      });
    }

    const userId = req.user?.id;
    return this.ordersService.checkout(
      checkoutDto,
      userId,
      idempotencyKey,
      xCartToken,
      req.ip,
      req.headers?.['user-agent'],
    );
  }

  @UseGuards(OptionalCustomerJwtAuthGuard)
  @Post()
  @ApiOperation({
    summary: 'Crear una orden directamente (interno / legado)',
    deprecated: true,
    description:
      'Endpoint descontinuado y blindado contra entradas externas no confiables. La creación de órdenes de comercio electrónico debe realizarse a través de POST /api/v1/orders/checkout.',
  })
  @ApiResponse({
    status: 201,
    description:
      'Orden creada exitosamente con precios y costos derivados internamente',
  })
  @ApiResponse({
    status: 400,
    description:
      'Datos inválidos o intento de inyección de campos no autorizados (VALIDATION_ERROR)',
  })
  @ApiResponse({
    status: 403,
    description:
      'Intento no autorizado de asociar la orden a un customerId ajeno (FORBIDDEN_CUSTOMER_MISMATCH)',
  })
  create(@Body() createOrderDto: CreateOrderDto, @Req() req: any) {
    const authenticatedUserId = req?.user?.id;
    return this.ordersService.create(createOrderDto, authenticatedUserId);
  }

  @UseGuards(OptionalCustomerJwtAuthGuard)
  @Get(':orderNumber')
  @ApiOperation({
    summary: 'Consultar detalles de una orden mediante su orderNumber',
    description:
      'Permite consultar una orden asociada al JWT del cliente propietario o mediante X-Order-Access-Token para pedidos de invitados.',
  })
  @ApiParam({
    name: 'orderNumber',
    description: 'Número único de orden (ej. A7K29P4Q)',
  })
  @ApiHeader({
    name: 'X-Order-Access-Token',
    required: false,
    description:
      'Token criptográfico para autorizar acceso a órdenes creadas por invitados',
  })
  @ApiResponse({
    status: 200,
    description: 'Detalles de la orden retornados exitosamente',
  })
  @ApiResponse({
    status: 401,
    description:
      'Acceso no autorizado debido a falta de token (ORDER_ACCESS_TOKEN_REQUIRED)',
  })
  @ApiResponse({
    status: 403,
    description: 'Permiso denegado para consultar la orden (ORDER_FORBIDDEN)',
  })
  @ApiResponse({
    status: 404,
    description: 'Orden no encontrada (ORDER_NOT_FOUND)',
  })
  async findOneByOrderNumber(
    @Param('orderNumber') orderNumber: string,
    @Req() req: any,
    @Headers('x-order-access-token') accessToken?: string,
  ) {
    return this.ordersService.findOneByOrderNumber(
      orderNumber,
      req.user,
      accessToken,
    );
  }

  @Patch(':id/status')
  @UseGuards(OrderStatusAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Actualizar estado de una orden por ID',
    description:
      'Actualiza el estado de la orden validando autenticación, permisos por rol (cajero, bodega, administrador, cliente), sucursal asignada y reglas canónicas de transición de estados.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID v4 único de la orden',
    example: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
  })
  @ApiResponse({
    status: 200,
    description: 'Estado de la orden actualizado exitosamente',
  })
  @ApiResponse({
    status: 400,
    description:
      'ID inválido o transición de estado no permitida (INVALID_ORDER_ID, INVALID_STATUS_TRANSITION)',
  })
  @ApiResponse({
    status: 401,
    description: 'Token de autenticación no provisto o inválido (UNAUTHORIZED)',
  })
  @ApiResponse({
    status: 403,
    description:
      'Permiso denegado por rol o sucursal ajena (FORBIDDEN_ROLE_TRANSITION, FORBIDDEN_BRANCH_MISMATCH, FORBIDDEN_CUSTOMER_MISMATCH)',
  })
  @ApiResponse({
    status: 404,
    description: 'Orden no encontrada (ORDER_NOT_FOUND)',
  })
  updateStatus(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() updateOrderStatusDto: UpdateOrderStatusDto,
    @Req() req?: any,
  ) {
    return this.ordersService.updateStatus(id, updateOrderStatusDto, req?.user);
  }

  @Post(':id/cancel')
  @UseGuards(OrderStatusAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Cancelar una orden aplicando propiedad y regla canCancelOrder',
  })
  @ApiResponse({ status: 200, description: 'Orden cancelada exitosamente' })
  @ApiResponse({ status: 403, description: 'Intento de cancelar orden ajena' })
  @ApiResponse({ status: 404, description: 'Orden no encontrada' })
  @ApiResponse({
    status: 409,
    description:
      'El pedido no puede cancelarse en su estado actual (ORDER_CANNOT_BE_CANCELLED)',
  })
  cancelOrder(
    @Param('id') id: string,
    @Body('reason') reason?: string,
    @Req() req?: any,
  ) {
    return this.ordersService.cancelOrder(id, req?.user, reason);
  }

  @Get(':id/composite-status')
  @ApiOperation({
    summary: 'Consultar estado compuesto de orden, stock y pasarela de pago',
    description:
      'Expone el estado de cumplimiento físico y financiero del reembolso sin ocultar discrepancias de pasarela.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID o número de la orden',
  })
  @ApiResponse({
    status: 200,
    description: 'Estado compuesto obtenido exitosamente',
  })
  @ApiResponse({
    status: 404,
    description: 'Orden no encontrada',
  })
  getCompositeStatus(@Param('id') id: string) {
    return this.ordersService.getCompositeStatus(id);
  }

  @Patch(':id/pickup-branch')
  @UseGuards(OptionalCustomerJwtAuthGuard)
  @ApiOperation({
    summary: 'Cambiar la sucursal de retiro de una orden antes de empaque',
    description:
      'Revalida la sucursal destino, libera reservas en la sucursal previa y adquiere nuevas reservas y stock bajo bloqueo pesimista.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID v4 o número de orden',
  })
  @ApiResponse({
    status: 200,
    description: 'Sucursal de retiro actualizada exitosamente',
  })
  @ApiResponse({
    status: 400,
    description:
      'Datos inválidos o estado no modificable (INVALID_DELIVERY_METHOD, ORDER_STATUS_NOT_MODIFIABLE)',
  })
  @ApiResponse({
    status: 404,
    description:
      'Orden o sucursal no encontrada (ORDER_NOT_FOUND, BRANCH_NOT_FOUND)',
  })
  @ApiResponse({
    status: 409,
    description:
      'Sucursal destino no disponible o conflicto de stock (BRANCH_NOT_AVAILABLE_FOR_PICKUP, BRANCH_MISMATCH, STOCK_CONFLICT)',
  })
  changePickupBranch(
    @Param('id') id: string,
    @Body('branchId') branchId: string,
    @Req() req?: any,
  ) {
    if (!branchId) {
      throw new BadRequestException({
        code: 'BRANCH_ID_REQUIRED',
        message:
          'El identificador de la nueva sucursal (branchId) es requerido',
      });
    }
    return this.ordersService.changePickupBranch(id, branchId, req?.user);
  }

  @UseGuards(OptionalCustomerJwtAuthGuard)
  @Get(':identifier/audit-history')
  @ApiOperation({
    summary: 'Consultar historial de auditoría inmutable de una orden',
    description:
      'Permite consultar el historial de auditoría detallado por orderNumber público, ID interno (UUID) o correlationId. Enmascara datos personales sensibles y vincula eventos de pago y movimientos de inventario.',
  })
  @ApiParam({
    name: 'identifier',
    description:
      'Número de orden público (orderNumber), ID interno (UUID) o correlationId',
  })
  @ApiHeader({
    name: 'X-Order-Access-Token',
    required: false,
    description:
      'Token criptográfico para autorizar acceso al historial de órdenes creadas como invitado',
  })
  @ApiResponse({
    status: 200,
    description: 'Historial de auditoría retornado exitosamente',
  })
  @ApiResponse({
    status: 403,
    description:
      'Acceso no autorizado al historial de auditoría (FORBIDDEN_AUDIT_ACCESS)',
  })
  @ApiResponse({
    status: 404,
    description:
      'Orden o registro de auditoría no encontrado (ORDER_NOT_FOUND)',
  })
  getAuditHistory(
    @Param('identifier') identifier: string,
    @Req() req: any,
    @Headers('x-order-access-token') accessToken?: string,
  ) {
    return this.ordersService.getAuditHistory(
      identifier,
      req?.user,
      accessToken,
    );
  }

  @Get(':id/receipt')
  @UseGuards(OptionalCustomerJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Consultar estado y metadatos seguros del comprobante oficial de pago',
    description:
      'Autorizado exclusivamente para el propietario de la orden o comprador invitado con X-Order-Access-Token válido. Nunca expone storageKey ni rutas internas S3.',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 o orderNumber de la orden' })
  @ApiHeader({ name: 'X-Order-Access-Token', required: false })
  @ApiResponse({
    status: 200,
    type: OrderReceiptMetadataDto,
    description: 'Metadatos y estado del comprobante (PENDING, READY, FAILED)',
  })
  @ApiResponse({
    status: 401,
    description: 'Autenticación o token de invitado requerido/expirado',
  })
  @ApiResponse({ status: 403, description: 'Acceso prohibido (anti-IDOR)' })
  @ApiResponse({ status: 404, description: 'Orden no encontrada' })
  @ApiResponse({
    status: 409,
    description: 'Comprobante no disponible o referencia inconsistente',
  })
  async getOrderReceipt(
    @Param('id') id: string,
    @Req() req: any,
    @Headers('x-order-access-token') accessToken?: string,
  ): Promise<OrderReceiptMetadataDto> {
    return this.wompiOrderReceiptService!.getReceiptMetadata({
      orderIdentifier: id,
      user: req?.user ?? null,
      guestAccessToken: accessToken ?? null,
    });
  }

  @Get(':id/receipt/download')
  @UseGuards(OptionalCustomerJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Descargar comprobante oficial Wompi (solo cuando status=READY)',
    description:
      'Sirve el binario privado desde NeonStorageService con cabeceras anti-caché y Content-Disposition sanitizado. Rechaza con 409 si está PENDING o FAILED.',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 o orderNumber de la orden' })
  @ApiHeader({ name: 'X-Order-Access-Token', required: false })
  @ApiResponse({ status: 200, description: 'Archivo binario del comprobante' })
  @ApiResponse({
    status: 401,
    description: 'Autenticación o token de invitado requerido/expirado',
  })
  @ApiResponse({ status: 403, description: 'Acceso prohibido (anti-IDOR)' })
  @ApiResponse({ status: 404, description: 'Orden o archivo no encontrado' })
  @ApiResponse({
    status: 409,
    description: 'Comprobante aún en PENDING o FAILED (RECEIPT_NOT_READY)',
  })
  async downloadOrderReceipt(
    @Param('id') id: string,
    @Req() req: any,
    @Res() res: Response,
    @Headers('x-order-access-token') accessToken?: string,
  ): Promise<void> {
    const payload = await this.wompiOrderReceiptService!.downloadReceiptFile({
      orderIdentifier: id,
      user: req?.user ?? null,
      guestAccessToken: accessToken ?? null,
    });

    res.setHeader('Content-Type', payload.contentType);
    res.setHeader('Content-Disposition', payload.contentDisposition);
    res.setHeader('Content-Length', String(payload.byteLength));
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, private',
    );
    res.setHeader('Pragma', 'no-cache');
    res.status(200).send(payload.content);
  }
}
