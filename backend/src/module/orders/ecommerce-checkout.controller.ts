import {
  Controller,
  Post,
  Body,
  Req,
  Headers,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiHeader } from '@nestjs/swagger';
import { OrdersService } from './orders.service';
import { CheckoutPreviewDto } from './dto/checkout.dto';
import { OptionalCustomerJwtAuthGuard } from '../customers/guards/optional-customer-jwt-auth.guard';
import { OrderErrorResponseDto } from './dto/order-error-response.dto';

@ApiTags('ecommerce-checkout')
@Controller('ecommerce/checkout')
export class EcommerceCheckoutController {
  constructor(private readonly ordersService: OrdersService) {}

  @UseGuards(OptionalCustomerJwtAuthGuard)
  @Post('preview')
  @ApiOperation({
    summary: 'Obtener previsualización del checkout sin efectos secundarios',
    description:
      'Calcula productos, variantes, stock, descuentos vigentes, costo de envío, total final en USD y los métodos de pago habilitados según la modalidad de entrega (WOMPI en línea si WOMPI_ENABLED=true y total >= 0.01 USD; PAY_AT_STORE únicamente en STORE_PICKUP si Iris lo autoriza; CARD excluido permanentemente). No genera escrituras en BD.',
  })
  @ApiHeader({
    name: 'x-cart-token',
    required: false,
    description: 'Token de carrito para invitados en flujo CART',
  })
  @ApiResponse({
    status: 200,
    description: 'Previsualización calculada con éxito',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          properties: {
            currency: { type: 'string', example: 'USD' },
            minimumOnlineAmount: { type: 'string', example: '0.01' },
            wompiEligible: { type: 'boolean', example: true },
            availablePaymentMethods: {
              type: 'array',
              items: { type: 'string', enum: ['WOMPI', 'PAY_AT_STORE'] },
              example: ['WOMPI'],
            },
            subtotal: { type: 'string', example: '100.00' },
            discountTotal: { type: 'string', example: '10.00' },
            shippingTotal: { type: 'string', example: '4.00' },
            total: { type: 'string', example: '94.00' },
            freeShippingApplied: { type: 'boolean', example: false },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    type: OrderErrorResponseDto,
    description:
      'Error por datos inválidos (INVALID_CONTACT_PHONE, INVALID_DELIVERY_DATA), método rechazado por política (WOMPI_PAYMENT_DISABLED, HISTORICAL_PAYMENT_METHOD_DEPRECATED, PAY_AT_STORE_DISABLED_BY_POLICY, INVALID_PAYMENT_COMBINATION) o producto no disponible/publicado',
  })
  @ApiResponse({
    status: 409,
    type: OrderErrorResponseDto,
    description:
      'Conflicto debido a cambio de precios/promoción vencida (PRICE_CHANGED) o falta de stock disponible (STOCK_CONFLICT)',
  })
  @ApiResponse({
    status: 422,
    type: OrderErrorResponseDto,
    description:
      'Monto mínimo en USD (< 0.01) no alcanzado para WOMPI (PAYMENT_METHOD_NOT_ALLOWED) o regla de negocio no procesable',
  })
  async preview(
    @Body() checkoutDto: CheckoutPreviewDto,
    @Req() req: any,
    @Headers('x-cart-token') xCartToken?: string,
  ) {
    const userId = req.user?.id;
    return this.ordersService.checkoutPreview(
      checkoutDto as any,
      userId,
      xCartToken,
    );
  }
}
