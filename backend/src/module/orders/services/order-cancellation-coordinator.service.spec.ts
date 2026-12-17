import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { OrderCancellationCoordinatorService } from './order-cancellation-coordinator.service';
import { Order } from '../entities/order.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { OrderItem } from '../entities/order-item.entity';
import { OrderStatusHistory } from '../entities/order-status-history.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentAttempt } from '../../payments/entities/payment-attempt.entity';
import { PaymentAttemptStatus } from '../../payments/enums/payment-attempt-status.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { InventoryReservation } from '../../inventory/entities/inventory-reservation.entity';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { MovementType } from '../../inventory/enums/movement-type.enum';
import { Product } from '../../products/entities/product.entity';

jest.mock('../../inventory/helpers/sync-inventory-stock.helper', () => ({
  syncInventoryStockAndProduct: jest.fn().mockResolvedValue(undefined),
}));

describe('OrderCancellationCoordinatorService', () => {
  let service: OrderCancellationCoordinatorService;

  beforeEach(() => {
    service = new OrderCancellationCoordinatorService();
  });

  describe('cancelOrder - Idempotency and Terminal States', () => {
    it('debe retornar no-op si el pedido ya esta cancelado (idempotencia)', async () => {
      const order: Partial<Order> = {
        id: 'ord-100',
        orderNumber: 'ORD-100',
        status: OrderStatus.CANCELLED,
      };

      const mockTx = {} as any;

      const result = await service.cancelOrder(order as Order, mockTx);

      expect(result.restoredItemsCount).toBe(0);
      expect(result.releasedReservationsCount).toBe(0);
      expect(result.order.status).toBe(OrderStatus.CANCELLED);
    });

    it('debe rechazar la cancelacion si el pedido esta en estado terminal DELIVERED', async () => {
      const order: Partial<Order> = {
        id: 'ord-101',
        orderNumber: 'ORD-101',
        status: OrderStatus.DELIVERED,
      };

      const mockTx = {} as any;

      await expect(
        service.cancelOrder(
          order as Order,
          mockTx,
          { role: 'ADMIN' },
          'Prueba',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('debe rechazar con 409 ConflictException cancelacion de un pedido ON_ROUTE si el solicitante es CLIENTE propietario', async () => {
      const order: Partial<Order> = {
        id: 'ord-102',
        orderNumber: 'ORD-102',
        status: OrderStatus.ON_ROUTE,
        customerId: 'customer-1',
      };

      const mockTx = {} as any;

      await expect(
        service.cancelOrder(
          order as Order,
          mockTx,
          { role: 'CLIENTE', id: 'customer-1' },
          'No quiero el pedido',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('debe permitir cancelacion de un pedido ON_ROUTE si el solicitante es ADMIN', async () => {
      const order: Partial<Order> = {
        id: 'ord-103',
        orderNumber: 'ORD-103',
        status: OrderStatus.ON_ROUTE,
        paymentMethod: PaymentMethod.CARD,
        items: [],
      };

      const savedEntities: any[] = [];
      const mockTx = {
        save: jest.fn().mockImplementation((entityClass, entity) => {
          savedEntities.push(entity || entityClass);
          return Promise.resolve(entity || entityClass);
        }),
        create: jest.fn().mockImplementation((entityClass, data) => data),
        find: jest.fn().mockResolvedValue([]),
        findOne: jest.fn().mockResolvedValue(null),
      } as any;

      const result = await service.cancelOrder(
        order as Order,
        mockTx,
        { role: 'ADMIN', id: 'admin-1' },
        'Emergencia logistica',
      );

      expect(result.order.status).toBe(OrderStatus.CANCELLED);
      expect(mockTx.save).toHaveBeenCalled();
    });

    it('debe rechazar si un cliente intenta cancelar el pedido de otro cliente', async () => {
      const order: Partial<Order> = {
        id: 'ord-104',
        orderNumber: 'ORD-104',
        status: OrderStatus.PENDING,
        customerId: 'customer-owner',
      };

      const mockTx = {} as any;

      await expect(
        service.cancelOrder(
          order as Order,
          mockTx,
          { role: 'CLIENTE', id: 'intruder-customer' },
          'Intento de cancelacion ajena',
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('cancelOrder - CARD Orders (PHYSICAL_STOCK_RESTORE)', () => {
    it('debe restaurar stock fisico en InventoryDetail, crear Kardex IN y dejar pago APPROVED en REFUND_PENDING sin simular reembolso falso', async () => {
      const item1: Partial<OrderItem> = {
        id: 'item-1',
        sku: 'SKU-SHIRT-M',
        quantity: 2,
      };

      const existingPayment: Partial<Payment> = {
        id: 'pay-1',
        orderId: 'ord-card-1',
        paymentMethod: PaymentMethod.CARD,
        status: PaymentStatus.APPROVED,
        amount: 50.0,
      };

      const order: Partial<Order> = {
        id: 'ord-card-1',
        orderNumber: 'ORD-CARD-1',
        status: OrderStatus.PAID,
        paymentMethod: PaymentMethod.CARD,
        items: [item1 as OrderItem],
      };

      const inventoryDetail: Partial<InventoryDetail> = {
        id: 'inv-det-1',
        inventoryId: 'inv-1',
        sku: 'SKU-SHIRT-M',
        stock: 5,
      };

      const savedEntities: any[] = [];
      const createdEntities: any[] = [];

      const mockTx = {
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(inventoryDetail),
        }),
        findOne: jest.fn().mockImplementation((entityClass, options) => {
          if (entityClass === Payment) {
            return Promise.resolve(existingPayment);
          }
          if (entityClass === InventoryDetail) {
            return Promise.resolve(inventoryDetail);
          }
          return Promise.resolve(null);
        }),
        save: jest.fn().mockImplementation((entityClass, entity) => {
          const target = entity !== undefined ? entity : entityClass;
          savedEntities.push(target);
          return Promise.resolve(target);
        }),
        create: jest.fn().mockImplementation((entityClass, data) => {
          createdEntities.push({ entityClass, data });
          return data;
        }),
      } as any;

      const result = await service.cancelOrder(
        order as Order,
        mockTx,
        { role: 'ADMIN', id: 'admin-1' },
        'Cliente solicito cancelacion antes del despacho',
        'corr-card-123',
      );

      expect(result.compensationStrategy).toBe('PHYSICAL_STOCK_RESTORE');
      expect(result.restoredItemsCount).toBe(1);
      expect(inventoryDetail.stock).toBe(7); // 5 + 2 restaurados

      // Verificar Kardex de entrada IN
      const movement = createdEntities.find(
        (e) => e.entityClass === InventoryMovement,
      );
      expect(movement).toBeDefined();
      expect(movement.data.type).toBe(MovementType.IN);
      expect(movement.data.quantity).toBe(2);
      expect(movement.data.stockBefore).toBe(5);
      expect(movement.data.stockAfter).toBe(7);

      expect(existingPayment.status).toBe(PaymentStatus.REFUND_PENDING);
      expect(existingPayment.refundReference).toBeNull();
      expect(existingPayment.refundedAt).toBeNull();
      expect(existingPayment.refundIdempotencyKey).toBeDefined();
      expect(result.financialStatus).toBe('REFUND_PENDING');

      // Verificar historial de auditoria
      const history = createdEntities.find(
        (e) => e.entityClass === OrderStatusHistory,
      );
      expect(history).toBeDefined();
      expect(history.data.statusAfter).toBe(OrderStatus.CANCELLED);
      expect(history.data.statusBefore).toBe(OrderStatus.PAID);
      expect(history.data.correlationId).toBe('corr-card-123');
    });

    it('debe desacoplar stock fisico y dinero: si la pasarela falla, el stock se restaura pero el pago queda en REFUND_FAILED', async () => {
      const item1: Partial<OrderItem> = {
        id: 'item-card-fail',
        sku: 'SKU-SHIRT-M',
        quantity: 2,
      };

      const existingPayment: Partial<Payment> = {
        id: 'pay-fail-1',
        orderId: 'ord-card-fail-1',
        paymentMethod: PaymentMethod.CARD,
        status: PaymentStatus.APPROVED,
        amount: 50.0,
      };

      const order: Partial<Order> = {
        id: 'ord-card-fail-1',
        orderNumber: 'ORD-CARD-FAIL-1',
        status: OrderStatus.PAID,
        paymentMethod: PaymentMethod.CARD,
        items: [item1 as OrderItem],
      };

      const inventoryDetail: Partial<InventoryDetail> = {
        id: 'inv-det-1',
        inventoryId: 'inv-1',
        sku: 'SKU-SHIRT-M',
        stock: 5,
      };

      const savedEntities: any[] = [];
      const createdEntities: any[] = [];

      const mockTx = {
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(inventoryDetail),
        }),
        findOne: jest.fn().mockImplementation((entityClass, options) => {
          if (entityClass === Payment) return Promise.resolve(existingPayment);
          if (entityClass === InventoryDetail)
            return Promise.resolve(inventoryDetail);
          return Promise.resolve(null);
        }),
        save: jest.fn().mockImplementation((c, e) => {
          const target = e !== undefined ? e : c;
          savedEntities.push(target);
          return Promise.resolve(target);
        }),
        create: jest.fn().mockImplementation((c, d) => {
          createdEntities.push({ entityClass: c, data: d });
          return d;
        }),
      } as any;

      const result = await service.cancelOrder(
        order as Order,
        mockTx,
        { role: 'ADMIN', id: 'admin-1' },
        'Cancelacion con fallo de pasarela bancaria',
        'corr-fail-123',
        { simulateGateway: 'FAIL', refundIdempotencyKey: 'idemp-fail-custom' },
      );

      // 1. La orden DEBE estar CANCELLED
      expect(result.order.status).toBe(OrderStatus.CANCELLED);

      // 2. El stock fisico DEBE estar RESTAURADO (5 + 2 = 7)
      expect(inventoryDetail.stock).toBe(7);
      expect(result.restoredItemsCount).toBe(1);

      // 3. El pago NO debe fingir que fue devuelto exitosamente: DEBE ser REFUND_FAILED
      expect(existingPayment.status).toBe(PaymentStatus.REFUND_FAILED);
      expect(existingPayment.refundFailedReason).toBeDefined();
      expect(existingPayment.refundIdempotencyKey).toBe('idemp-fail-custom');
      expect(result.financialStatus).toBe('REFUND_FAILED');
    });

    it('debe registrar REFUND_PENDING si la pasarela requiere liquidacion asincrona', async () => {
      const item1: Partial<OrderItem> = {
        id: 'item-card-async',
        sku: 'SKU-SHIRT-M',
        quantity: 1,
      };

      const existingPayment: Partial<Payment> = {
        id: 'pay-async-1',
        orderId: 'ord-card-async-1',
        paymentMethod: PaymentMethod.CARD,
        status: PaymentStatus.APPROVED,
        amount: 25.0,
      };

      const order: Partial<Order> = {
        id: 'ord-card-async-1',
        orderNumber: 'ORD-CARD-ASYNC-1',
        status: OrderStatus.PAID,
        paymentMethod: PaymentMethod.CARD,
        items: [item1 as OrderItem],
      };

      const inventoryDetail: Partial<InventoryDetail> = {
        id: 'inv-det-1',
        inventoryId: 'inv-1',
        sku: 'SKU-SHIRT-M',
        stock: 10,
      };

      const mockTx = {
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(inventoryDetail),
        }),
        findOne: jest.fn().mockImplementation((entityClass) => {
          if (entityClass === Payment) return Promise.resolve(existingPayment);
          if (entityClass === InventoryDetail)
            return Promise.resolve(inventoryDetail);
          return Promise.resolve(null);
        }),
        save: jest.fn().mockImplementation((c, e) => Promise.resolve(e || c)),
        create: jest.fn().mockImplementation((c, d) => d),
      } as any;

      const result = await service.cancelOrder(
        order as Order,
        mockTx,
        { role: 'ADMIN' },
        'Cancelacion asincrona',
        'corr-async-123',
        { simulateGateway: 'PENDING' },
      );

      expect(result.order.status).toBe(OrderStatus.CANCELLED);
      expect(inventoryDetail.stock).toBe(11);
      expect(existingPayment.status).toBe(PaymentStatus.REFUND_PENDING);
      expect(result.financialStatus).toBe('REFUND_PENDING');
    });
  });

  describe('cancelOrder - PAY_AT_STORE Orders (LOGICAL_RESERVATION_RELEASE)', () => {
    it('debe liberar reservas logicas sin inflar el stock fisico de InventoryDetail', async () => {
      const item1: Partial<OrderItem> = {
        id: 'item-store-1',
        sku: 'SKU-PANTS-32',
        quantity: 3,
      };

      const reservation: Partial<InventoryReservation> = {
        id: 'res-1',
        orderId: 'ord-store-1',
        inventoryId: 'inv-master-1',
        inventoryDetailId: 'inv-det-store-1',
        quantity: 3,
        status: ReservationStatus.ACTIVE,
      };

      const masterInventory: Partial<Inventory> = {
        id: 'inv-master-1',
        reserved: 5,
        totalStock: 10,
      };

      const existingPayment: Partial<Payment> = {
        id: 'pay-store-1',
        orderId: 'ord-store-1',
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        status: PaymentStatus.PENDING,
        amount: 75.0,
      };

      const order: Partial<Order> = {
        id: 'ord-store-1',
        customerId: 'client-1',
        orderNumber: 'ORD-STORE-1',
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        items: [item1 as OrderItem],
      };

      const savedEntities: any[] = [];
      const createdEntities: any[] = [];

      const mockTx = {
        find: jest.fn().mockImplementation((entityClass, options) => {
          if (entityClass === InventoryReservation) {
            return Promise.resolve([reservation]);
          }
          return Promise.resolve([]);
        }),
        findOne: jest.fn().mockImplementation((entityClass, options) => {
          if (entityClass === Payment) {
            return Promise.resolve(existingPayment);
          }
          if (entityClass === Inventory) {
            return Promise.resolve(masterInventory);
          }
          return Promise.resolve(null);
        }),
        save: jest.fn().mockImplementation((entityClass, entity) => {
          const target = entity !== undefined ? entity : entityClass;
          savedEntities.push(target);
          return Promise.resolve(target);
        }),
        create: jest.fn().mockImplementation((entityClass, data) => {
          createdEntities.push({ entityClass, data });
          return data;
        }),
      } as any;

      const result = await service.cancelOrder(
        order as Order,
        mockTx,
        { role: 'CLIENTE', id: 'client-1' },
        'Decidi no retirar el pedido',
      );

      expect(result.compensationStrategy).toBe('LOGICAL_RESERVATION_RELEASE');
      expect(result.releasedReservationsCount).toBe(1);

      // Reserva marcada como RELEASED
      expect(reservation.status).toBe(ReservationStatus.RELEASED);

      // Stock reservado maestro decrementado de 5 a 2
      expect(masterInventory.reserved).toBe(2);

      // Pago cancelado
      expect(existingPayment.status).toBe(PaymentStatus.CANCELLED);

      // No se modifico InventoryDetail fisico (evitando inflacion de stock)
      const detailSaves = savedEntities.filter(
        (e) => e.inventoryId === 'inv-det-store-1',
      );
      expect(detailSaves.length).toBe(0);

      // Movimiento Kardex generado registra liberacion logica
      const reservationMovements = createdEntities.filter(
        (e) => e.entityClass === InventoryMovement,
      );
      expect(reservationMovements.length).toBe(1);
      expect(reservationMovements[0].data.notes).toContain(
        'Liberación lógica de reserva',
      );
    });

    it('debe fallar si una de las reservas ya fue CONSUMED', async () => {
      const order: Partial<Order> = {
        id: 'ord-consumed-1',
        orderNumber: 'ORD-CONS-1',
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        items: [],
      };

      const reservation: Partial<InventoryReservation> = {
        id: 'res-consumed',
        orderId: 'ord-consumed-1',
        status: ReservationStatus.CONSUMED,
      };

      const mockTx = {
        find: jest.fn().mockResolvedValue([reservation]),
        findOne: jest.fn().mockResolvedValue(null),
      } as any;

      await expect(
        service.cancelOrder(
          order as Order,
          mockTx,
          { role: 'ADMIN' },
          'Cancelacion tardia',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe omitir reservas ya en estado RELEASED sin reintentar decrementos', async () => {
      const order: Partial<Order> = {
        id: 'ord-already-rel',
        orderNumber: 'ORD-REL-1',
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        items: [],
      };

      const reservation: Partial<InventoryReservation> = {
        id: 'res-rel',
        orderId: 'ord-already-rel',
        status: ReservationStatus.RELEASED,
      };

      const savedEntities: any[] = [];
      const mockTx = {
        find: jest.fn().mockResolvedValue([reservation]),
        findOne: jest.fn().mockResolvedValue(null),
        save: jest.fn().mockImplementation((c, e) => {
          savedEntities.push(e || c);
          return Promise.resolve(e || c);
        }),
        create: jest.fn().mockImplementation((c, d) => d),
      } as any;

      const result = await service.cancelOrder(order as Order, mockTx, {
        role: 'ADMIN',
      });
      expect(result.releasedReservationsCount).toBe(0);
      expect(savedEntities.find((e) => e.id === 'res-rel')).toBeUndefined();
    });
  });

  describe('cancelOrder - End-to-end idempotent cycle & multiple items', () => {
    it('debe manejar multiples items y fallback a lookup por producto si sku falta', async () => {
      const itemWithSku: Partial<OrderItem> = {
        id: 'item-sku',
        sku: 'SKU-001',
        quantity: 1,
      };
      const itemWithProduct: Partial<OrderItem> = {
        id: 'item-prod',
        quantity: 2,
        product: { id: 'prod-uuid-9' } as any,
        size: 'L',
        color: 'Black',
      };

      const order: Partial<Order> = {
        id: 'ord-multi-1',
        orderNumber: 'ORD-MULTI-1',
        status: OrderStatus.PAID,
        paymentMethod: PaymentMethod.CARD,
        items: [itemWithSku as OrderItem, itemWithProduct as OrderItem],
      };

      const detail1: Partial<InventoryDetail> = {
        id: 'det-1',
        inventoryId: 'inv-1',
        sku: 'SKU-001',
        stock: 10,
      };
      const detail2: Partial<InventoryDetail> = {
        id: 'det-2',
        inventoryId: 'inv-2',
        stock: 4,
      };

      const mockTx = {
        createQueryBuilder: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(detail1),
          getMany: jest.fn().mockResolvedValue([]),
        }),
        findOne: jest.fn().mockImplementation((entityClass, options) => {
          if (entityClass?.name === 'Product' || entityClass === Product) {
            return Promise.resolve({
              id: 'prod-uuid-9',
              inventory: { id: 'inv-2' },
            });
          }
          if (
            entityClass?.name === 'InventoryDetail' ||
            entityClass === InventoryDetail
          ) {
            return Promise.resolve(detail2);
          }
          return Promise.resolve(null);
        }),
        save: jest.fn().mockImplementation((c, e) => Promise.resolve(e || c)),
        create: jest.fn().mockImplementation((c, d) => d),
      } as any;

      const result = await service.cancelOrder(order as Order, mockTx, {
        role: 'ADMIN',
      });
      expect(result.restoredItemsCount).toBe(2);
      expect(detail1.stock).toBe(11); // 10 + 1
      expect(detail2.stock).toBe(6); // 4 + 2

      // Segunda llamada con la misma orden ya cancelada: Idempotencia estricta
      const repeatedResult = await service.cancelOrder(order as Order, mockTx, {
        role: 'ADMIN',
      });
      expect(repeatedResult.restoredItemsCount).toBe(0);
      expect(detail1.stock).toBe(11); // No incrementa de nuevo
      expect(detail2.stock).toBe(6);
    });
  });

  describe('BE-WOMPI-28: Bloqueo de cancelación en UNKNOWN/APPROVED y desactivación de intento ACTIVE', () => {
    it('rechaza cancelar una orden WOMPI si su PaymentAttempt está en estado UNKNOWN o APPROVED', async () => {
      const order: Partial<Order> = {
        id: 'ord-wmp-cancel-blocked',
        orderNumber: 'ORD-WMP-BLK',
        status: OrderStatus.NEW,
        paymentMethod: PaymentMethod.WOMPI,
        items: [],
      };

      const makeTxWithAttempt = (attemptStatus: PaymentAttemptStatus) =>
        ({
          findOne: jest.fn().mockImplementation((cls: any) => {
            if (cls === Payment) {
              return Promise.resolve({
                id: 'pay-wmp-blk',
                orderId: 'ord-wmp-cancel-blocked',
                paymentMethod: PaymentMethod.WOMPI,
                status: PaymentStatus.PENDING,
              });
            }
            return Promise.resolve(null);
          }),
          find: jest.fn().mockImplementation((cls: any) => {
            if (cls === PaymentAttempt) {
              return Promise.resolve([
                {
                  id: 'att-blk',
                  paymentId: 'pay-wmp-blk',
                  status: attemptStatus,
                },
              ]);
            }
            return Promise.resolve([]);
          }),
          save: jest.fn(),
        }) as any;

      await expect(
        service.cancelOrder(
          order as Order,
          makeTxWithAttempt(PaymentAttemptStatus.UNKNOWN),
          { role: 'ADMIN' },
        ),
      ).rejects.toThrow(ConflictException);

      await expect(
        service.cancelOrder(
          order as Order,
          makeTxWithAttempt(PaymentAttemptStatus.APPROVED),
          { role: 'ADMIN' },
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('marca intento ACTIVE como DISABLED dentro del lock al cancelar orden WOMPI sin cobro', async () => {
      const order: Partial<Order> = {
        id: 'ord-wmp-cancel-ok',
        orderNumber: 'ORD-WMP-OK',
        status: OrderStatus.NEW,
        paymentMethod: PaymentMethod.WOMPI,
        items: [],
      };
      const activeAttempt: any = {
        id: 'att-act-1',
        paymentId: 'pay-wmp-ok',
        status: PaymentAttemptStatus.ACTIVE,
      };
      const mockTx: any = {
        findOne: jest.fn().mockImplementation((cls: any) => {
          if (cls === Payment) {
            return Promise.resolve({
              id: 'pay-wmp-ok',
              orderId: 'ord-wmp-cancel-ok',
              paymentMethod: PaymentMethod.WOMPI,
              status: PaymentStatus.PENDING,
            });
          }
          return Promise.resolve(null);
        }),
        find: jest.fn().mockImplementation((cls: any) => {
          if (cls === PaymentAttempt) return Promise.resolve([activeAttempt]);
          return Promise.resolve([]);
        }),
        save: jest
          .fn()
          .mockImplementation((_cls: any, d: any) => Promise.resolve(d)),
        create: jest.fn().mockImplementation((_cls: any, d: any) => d),
      };

      const res = await service.cancelOrder(order as Order, mockTx, {
        role: 'ADMIN',
      });
      expect(res.order.status).toBe(OrderStatus.CANCELLED);
      expect(activeAttempt.status).toBe(PaymentAttemptStatus.DISABLED);
    });
  });
});
