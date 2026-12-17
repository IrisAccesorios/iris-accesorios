import { HttpStatus } from '@nestjs/common';
import {
  OrderDomainException,
  OrderItemErrorDetail,
} from './order-domain.exception';
import { OrderErrorCode } from '../enums/order-error-code.enum';
import { OrderStatus } from '../enums/order-status.enum';

describe('OrderDomainException', () => {
  describe('Mapeo de codigos y estados HTTP', () => {
    it('debe mapear STOCK_CONFLICT al codigo de estado HTTP 409 Conflict', () => {
      const ex = OrderDomainException.stockConflict([]);
      expect(ex.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(ex.errorCode).toBe(OrderErrorCode.STOCK_CONFLICT);
      const res: any = ex.getResponse();
      expect(res.success).toBe(false);
      expect(res.error.code).toBe(OrderErrorCode.STOCK_CONFLICT);
    });

    it('debe mapear PRICE_CHANGED al codigo de estado HTTP 409 Conflict', () => {
      const ex = OrderDomainException.priceChanged([]);
      expect(ex.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(ex.errorCode).toBe(OrderErrorCode.PRICE_CHANGED);
      const res: any = ex.getResponse();
      expect(res.success).toBe(false);
      expect(res.error.code).toBe(OrderErrorCode.PRICE_CHANGED);
    });

    it('debe mapear PAYMENT_FAILED al codigo de estado HTTP 422 Unprocessable Entity', () => {
      const ex = OrderDomainException.paymentFailed(
        'Fondos insuficientes en la tarjeta',
      );
      expect(ex.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(ex.errorCode).toBe(OrderErrorCode.PAYMENT_FAILED);
      const res: any = ex.getResponse();
      expect(res.success).toBe(false);
      expect(res.error.code).toBe(OrderErrorCode.PAYMENT_FAILED);
      expect(res.error.message).toBe('Fondos insuficientes en la tarjeta');
    });

    it('debe mapear CANNOT_CANCEL_TERMINAL_ORDER al codigo de estado HTTP 409 Conflict', () => {
      const ex = OrderDomainException.cannotCancelTerminalOrder(
        'ORD-999',
        OrderStatus.DELIVERED,
      );
      expect(ex.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(ex.errorCode).toBe(OrderErrorCode.CANNOT_CANCEL_TERMINAL_ORDER);
      const res: any = ex.getResponse();
      expect(res.error.details.currentStatus).toBe(OrderStatus.DELIVERED);
    });

    it('debe mapear FORBIDDEN_ROLE_TRANSITION al codigo de estado HTTP 403 Forbidden', () => {
      const ex = OrderDomainException.forbiddenRoleTransition();
      expect(ex.getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect(ex.errorCode).toBe(OrderErrorCode.FORBIDDEN_ROLE_TRANSITION);
    });

    it('debe mapear ORDER_NOT_FOUND al codigo de estado HTTP 404 Not Found', () => {
      const ex = OrderDomainException.orderNotFound('ORD-000');
      expect(ex.getStatus()).toBe(HttpStatus.NOT_FOUND);
      expect(ex.errorCode).toBe(OrderErrorCode.ORDER_NOT_FOUND);
      const res: any = ex.getResponse();
      expect(res.error.details.identifier).toBe('ORD-000');
    });

    it('debe mapear BRANCH_NOT_AVAILABLE_FOR_PICKUP al codigo de estado HTTP 422 Unprocessable Entity', () => {
      const ex =
        OrderDomainException.branchNotAvailableForPickup('Sucursal Central');
      expect(ex.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(ex.errorCode).toBe(OrderErrorCode.BRANCH_NOT_AVAILABLE_FOR_PICKUP);
    });
  });

  describe('Control de acceso a itemId y variantId', () => {
    const rawItems: OrderItemErrorDetail[] = [
      {
        productId: 'prod-uuid-1',
        variantId: 'var-uuid-internal-1',
        itemId: 'item-uuid-internal-1',
        inventoryDetailId: 'inv-detail-1',
        sku: 'SKU-TEST',
        requestedQuantity: 5,
        availableStock: 2,
      },
    ];

    it('debe incluir itemId y variantId cuando el cliente posee autorizacion', () => {
      const ex = OrderDomainException.stockConflict(rawItems, true);
      const res: any = ex.getResponse();

      const item = res.error.details.items[0];
      expect(item.productId).toBe('prod-uuid-1');
      expect(item.variantId).toBe('var-uuid-internal-1');
      expect(item.itemId).toBe('item-uuid-internal-1');
      expect(item.inventoryDetailId).toBe('inv-detail-1');
      expect(item.requestedQuantity).toBe(5);
      expect(item.availableStock).toBe(2);
    });

    it('debe omitir itemId y variantId cuando el cliente no posee autorizacion para evitar enumeracion', () => {
      const ex = OrderDomainException.stockConflict(rawItems, false);
      const res: any = ex.getResponse();

      const item = res.error.details.items[0];
      expect(item.productId).toBe('prod-uuid-1');
      expect(item.variantId).toBeUndefined();
      expect(item.itemId).toBeUndefined();
      expect(item.inventoryDetailId).toBeUndefined();
      expect(item.requestedQuantity).toBe(5);
      expect(item.availableStock).toBe(2);
    });
  });

  describe('Exclusion estricta de trazas internas y SQL', () => {
    it('debe suprimir campos stack, sql y query de los detalles del error', () => {
      const dirtyDetails = {
        productId: 'prod-1',
        variantId: 'var-1',
        sql: 'SELECT * FROM orders WHERE secret = true',
        query: 'UPDATE payments SET status = 1',
        stack: 'Error: QueryFailedError at query-runner.js:12',
      };

      const ex = new OrderDomainException(
        OrderErrorCode.STOCK_CONFLICT,
        'Conflicto',
        HttpStatus.CONFLICT,
        dirtyDetails,
        true,
      );

      const res: any = ex.getResponse();
      expect(res.error.details.productId).toBe('prod-1');
      expect(res.error.details.sql).toBeUndefined();
      expect(res.error.details.query).toBeUndefined();
      expect(res.error.details.stack).toBeUndefined();
    });
  });
});
