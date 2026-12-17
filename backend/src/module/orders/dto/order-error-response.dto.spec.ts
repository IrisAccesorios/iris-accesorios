import {
  OrderErrorResponseDto,
  ORDER_ERROR_RESPONSE_EXAMPLES,
} from './order-error-response.dto';
import { OrderErrorCode } from '../enums/order-error-code.enum';

describe('OrderErrorResponseDto', () => {
  describe('Snapshots de respuestas OpenAPI y catalogo de errores', () => {
    it('debe contener snapshot valido de STOCK_CONFLICT con estructura para Web y POS', () => {
      const snapshot = ORDER_ERROR_RESPONSE_EXAMPLES.STOCK_CONFLICT.value;

      expect(snapshot.success).toBe(false);
      expect(snapshot.error.code).toBe(OrderErrorCode.STOCK_CONFLICT);
      expect(snapshot.error.message).toBeDefined();
      expect(snapshot.error.details.items).toBeInstanceOf(Array);
      expect(snapshot.error.details.items[0]).toHaveProperty('productId');
      expect(snapshot.error.details.items[0]).toHaveProperty(
        'requestedQuantity',
      );
      expect(snapshot.error.details.items[0]).toHaveProperty('availableStock');
      expect(snapshot.timestamp).toBeDefined();
    });

    it('debe contener snapshot valido de PRICE_CHANGED', () => {
      const snapshot = ORDER_ERROR_RESPONSE_EXAMPLES.PRICE_CHANGED.value;

      expect(snapshot.success).toBe(false);
      expect(snapshot.error.code).toBe(OrderErrorCode.PRICE_CHANGED);
      expect(snapshot.error.details.items[0]).toHaveProperty('cartPrice');
      expect(snapshot.error.details.items[0]).toHaveProperty('currentPrice');
    });

    it('debe contener snapshot valido de PAYMENT_FAILED', () => {
      const snapshot = ORDER_ERROR_RESPONSE_EXAMPLES.PAYMENT_FAILED.value;

      expect(snapshot.success).toBe(false);
      expect(snapshot.error.code).toBe(OrderErrorCode.PAYMENT_FAILED);
      expect(snapshot.error.details).toHaveProperty('gatewayResponseCode');
    });

    it('debe contener snapshot valido de CANNOT_CANCEL_TERMINAL_ORDER', () => {
      const snapshot =
        ORDER_ERROR_RESPONSE_EXAMPLES.CANNOT_CANCEL_TERMINAL_ORDER.value;

      expect(snapshot.success).toBe(false);
      expect(snapshot.error.code).toBe(
        OrderErrorCode.CANNOT_CANCEL_TERMINAL_ORDER,
      );
      expect(snapshot.error.details).toHaveProperty('orderNumber');
      expect(snapshot.error.details).toHaveProperty('currentStatus');
    });

    it('debe contener snapshot valido de FORBIDDEN_ROLE_TRANSITION', () => {
      const snapshot =
        ORDER_ERROR_RESPONSE_EXAMPLES.FORBIDDEN_ROLE_TRANSITION.value;

      expect(snapshot.success).toBe(false);
      expect(snapshot.error.code).toBe(
        OrderErrorCode.FORBIDDEN_ROLE_TRANSITION,
      );
    });

    it('debe contener snapshot valido de BRANCH_NOT_AVAILABLE_FOR_PICKUP', () => {
      const snapshot =
        ORDER_ERROR_RESPONSE_EXAMPLES.BRANCH_NOT_AVAILABLE_FOR_PICKUP.value;

      expect(snapshot.success).toBe(false);
      expect(snapshot.error.code).toBe(
        OrderErrorCode.BRANCH_NOT_AVAILABLE_FOR_PICKUP,
      );
    });
  });

  describe('Instanciacion y serializacion del DTO', () => {
    it('debe instanciarse correctamente con datos requeridos', () => {
      const dto = new OrderErrorResponseDto();
      dto.success = false;
      dto.error = {
        code: OrderErrorCode.STOCK_CONFLICT,
        message: 'Stock insuficiente',
      };
      dto.timestamp = new Date().toISOString();

      expect(dto.success).toBe(false);
      expect(dto.error.code).toBe(OrderErrorCode.STOCK_CONFLICT);
      expect(dto.error.message).toBe('Stock insuficiente');
      expect(dto.timestamp).toBeDefined();
    });
  });
});
