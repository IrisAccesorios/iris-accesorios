import { ApiProperty } from '@nestjs/swagger';
import { OrderErrorCode } from '../enums/order-error-code.enum';

/**
 * Detalle estandarizado del error retornado al cliente.
 */
export class OrderErrorDetailDto {
  @ApiProperty({
    description: 'Código canónico de error estandarizado del módulo de órdenes',
    enum: OrderErrorCode,
    example: OrderErrorCode.STOCK_CONFLICT,
  })
  code!: string;

  @ApiProperty({
    description:
      'Mensaje descriptivo del error en español técnico y sin fugas de infraestructura',
    example: 'Stock insuficiente para uno o más productos solicitados',
  })
  message!: string;

  @ApiProperty({
    description:
      'Detalles técnicos o lista de ítems afectados (sanitizados según autorización)',
    required: false,
    example: {
      items: [
        {
          productId: 'prod-uuid-1',
          variantId: 'var-uuid-1',
          requestedQuantity: 2,
          availableStock: 0,
        },
      ],
    },
  })
  details?: Record<string, any>;
}

/**
 * DTO envoltorio estándar para cualquier respuesta de error (400, 403, 404, 409, 422).
 */
export class OrderErrorResponseDto {
  @ApiProperty({
    description:
      'Indicador booleano de éxito de la operación (siempre false en errores)',
    example: false,
  })
  success!: boolean;

  @ApiProperty({
    description: 'Estructura canónica del error',
    type: () => OrderErrorDetailDto,
  })
  error!: OrderErrorDetailDto;

  @ApiProperty({
    description: 'Estampa de tiempo ISO 8601 en la que se generó el error',
    example: '2026-10-29T18:30:00.000Z',
  })
  timestamp!: string;
}

/**
 * Snapshots y ejemplos de respuestas de error documentados para OpenAPI / Swagger.
 */
export const ORDER_ERROR_RESPONSE_EXAMPLES = {
  CARD_DATA_NOT_ALLOWED: {
    summary: '400 Bad Request - Datos de tarjeta o simulación no permitidos',
    description:
      'Ocurre cuando el cliente envía card, cardNumber, pan, cvv, cardLastFour, cardBrand, cardToken o simulateSuccess en el checkout online.',
    value: {
      success: false,
      error: {
        code: OrderErrorCode.CARD_DATA_NOT_ALLOWED,
        message:
          'No se permite enviar datos de tarjeta ni banderas de simulación en el checkout online.',
        details: {
          forbiddenFields: ['card'],
        },
      },
      timestamp: '2026-12-15T19:56:00.000Z',
    },
  },
  INVALID_CONTACT_PHONE: {
    summary: '400 Bad Request - Teléfono de contacto inválido',
    description:
      'Ocurre cuando el número de teléfono no cumple con los formatos permitidos de El Salvador.',
    value: {
      success: false,
      error: {
        code: OrderErrorCode.INVALID_CONTACT_PHONE,
        message:
          'El número de teléfono de contacto no es válido. Debe ser un número de El Salvador de 8 dígitos locales (ej: 71234567, 7123 4567 o +50371234567).',
        details: {
          field: 'contact.phone',
        },
      },
      timestamp: '2026-10-29T18:30:00.000Z',
    },
  },
  STOCK_CONFLICT: {
    summary: '409 Conflict - Stock insuficiente',
    description:
      'Ocurre cuando el stock físico o lógico no alcanza para cubrir la cantidad solicitada.',
    value: {
      success: false,
      error: {
        code: OrderErrorCode.STOCK_CONFLICT,
        message: 'Stock insuficiente para uno o más productos solicitados',
        details: {
          items: [
            {
              productId: 'prod-uuid-1',
              variantId: 'var-uuid-1',
              requestedQuantity: 2,
              availableStock: 0,
            },
          ],
        },
      },
      timestamp: '2026-10-29T18:30:00.000Z',
    },
  },
  PRICE_CHANGED: {
    summary: '409 Conflict - Variación de precio',
    description:
      'Ocurre cuando el precio de catálogo cambió desde que el usuario agregó el ítem al carrito.',
    value: {
      success: false,
      error: {
        code: OrderErrorCode.PRICE_CHANGED,
        message:
          'El precio de uno o más productos ha variado respecto a su carrito',
        details: {
          items: [
            {
              productId: 'prod-uuid-1',
              variantId: 'var-uuid-1',
              cartPrice: 25.0,
              currentPrice: 30.0,
            },
          ],
        },
      },
      timestamp: '2026-10-29T18:30:00.000Z',
    },
  },
  PAYMENT_FAILED: {
    summary: '422 Unprocessable Entity - Pago rechazado',
    description:
      'Ocurre cuando la pasarela de pagos rechaza la transacción por fondos insuficientes o tarjeta inválida.',
    value: {
      success: false,
      error: {
        code: OrderErrorCode.PAYMENT_FAILED,
        message: 'El pago fue rechazado por la pasarela de pagos',
        details: {
          gatewayResponseCode: '05',
          gatewayMessage: 'Do not honor / Fondos insuficientes',
        },
      },
      timestamp: '2026-10-29T18:30:00.000Z',
    },
  },
  CANNOT_CANCEL_TERMINAL_ORDER: {
    summary: '409 Conflict - Cancelación prohibida en orden terminal',
    description:
      'Ocurre al intentar cancelar una orden que ya está en estado DELIVERED o CANCELLED.',
    value: {
      success: false,
      error: {
        code: OrderErrorCode.CANNOT_CANCEL_TERMINAL_ORDER,
        message:
          "No se puede cancelar la orden ORD-777 porque se encuentra en estado terminal 'DELIVERED'",
        details: {
          orderNumber: 'ORD-777',
          currentStatus: 'DELIVERED',
        },
      },
      timestamp: '2026-10-29T18:30:00.000Z',
    },
  },
  FORBIDDEN_ROLE_TRANSITION: {
    summary: '403 Forbidden - Transición no autorizada para el rol',
    description:
      'Ocurre cuando un actor sin los permisos necesarios intenta cambiar el estado de una orden.',
    value: {
      success: false,
      error: {
        code: OrderErrorCode.FORBIDDEN_ROLE_TRANSITION,
        message:
          'Los clientes sólo están autorizados para cancelar sus propios pedidos',
      },
      timestamp: '2026-10-29T18:30:00.000Z',
    },
  },
  BRANCH_NOT_AVAILABLE_FOR_PICKUP: {
    summary: '422 Unprocessable Entity - Sucursal inactiva para retiro',
    description:
      'Ocurre si la sucursal seleccionada está inactiva o no admite retiro en tienda.',
    value: {
      success: false,
      error: {
        code: OrderErrorCode.BRANCH_NOT_AVAILABLE_FOR_PICKUP,
        message:
          "La sucursal 'Sucursal Santa Ana' no se encuentra activa o no está habilitada para retiro en tienda",
      },
      timestamp: '2026-10-29T18:30:00.000Z',
    },
  },
};
