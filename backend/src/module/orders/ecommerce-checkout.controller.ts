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
import { CheckoutDto } from './dto/checkout.dto';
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
      'Calcula productos, variantes, stock, descuentos, costo de envío y total final. Admite compras directas (BUY_NOW) o mediante carrito (CART) para clientes autenticados o compradores invitados. Retorna montos formateados como string decimal con dos posiciones.',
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
            subtotal: { type: 'string', example: '100.00' },
            discountTotal: { type: 'string', example: '10.00' },
            shippingTotal: { type: 'string', example: '4.00' },
            total: { type: 'string', example: '95.00' },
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
      'Error por datos de contacto inválidos (INVALID_CONTACT_PHONE), datos de entrega incompletos o combinación inválida de pago y método de envío',
  })
  @ApiResponse({
    status: 409,
    type: OrderErrorResponseDto,
    description:
      'Conflicto debido a cambio de precios (PRICE_CHANGED) o falta de stock disponible (STOCK_CONFLICT)',
  })
  @ApiResponse({
    status: 422,
    type: OrderErrorResponseDto,
    description:
      'Sucursal no disponible para retiro o regla de negocio no procesable',
  })
  async preview(
    @Body() checkoutDto: CheckoutDto,
    @Req() req: any,
    @Headers('x-cart-token') xCartToken?: string,
  ) {
    const userId = req.user?.id;
    return this.ordersService.checkoutPreview(checkoutDto, userId, xCartToken);
  }
}
