import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  MethodNotAllowedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { OrdersService } from '../orders.service';
import { Order } from '../entities/order.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { OrderStatusHistory } from '../entities/order-status-history.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { GuestCustomer } from '../entities/guest-customer.entity';
import { Branch } from '../../branches/entities/branch.entity';
import { Product } from '../../products/entities/product.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { CheckoutIdempotency } from '../entities/checkout-idempotency.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { MovementType } from '../../inventory/enums/movement-type.enum';
import { MovementChannel } from '../../inventory/enums/movement-channel.enum';
import { OrderStatusHistorySubscriber } from '../subscribers/order-status-history.subscriber';
import {
  maskEmail,
  maskPhone,
  maskDocument,
  maskSensitiveText,
} from '../utils/pii-masking.util';

describe('OrdersService', () => {
  describe('Auditoría Detallada y Trazabilidad de Pedidos', () => {
    let service: OrdersService;
    let mockOrderRepo: any;
    let mockHistoryRepo: any;
    let mockPaymentRepo: any;
    let mockMovementRepo: any;
    let mockManager: any;

    const mockOrderId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
    const mockOrderNumber = 'A7K29P4Q';
    const mockCorrelationId = 'corr-uuid-11223344-5566';
    const mockCustomerId = 'cust-uuid-12345';

    const baseOrder: Partial<Order> = {
      id: mockOrderId,
      orderNumber: mockOrderNumber,
      status: OrderStatus.READY_FOR_PICKUP,
      customerId: mockCustomerId,
      customerEmail: 'diego.cliente@empresa.com',
      customerPhone: '+503 7123-4567',
      statusHistory: [],
    };

    const mockHistories: Partial<OrderStatusHistory>[] = [
      {
        id: 'hist-1',
        statusBefore: null,
        statusAfter: OrderStatus.NEW,
        changedById: null,
        notes:
          'Creación de orden por cliente diego.cliente@empresa.com con tel 7123-4567',
        correlationId: mockCorrelationId,
        changedAt: new Date('2026-10-29T10:00:00Z'),
      },
      {
        id: 'hist-2',
        statusBefore: OrderStatus.NEW,
        statusAfter: OrderStatus.READY_FOR_PICKUP,
        changedById: 'staff-uuid-999',
        changedBy: { id: 'staff-uuid-999', roles: [{ name: 'BODEGA' }] } as any,
        notes: 'Mercadería empaquetada. DUI presentado para retiro: 01234567-8',
        correlationId: mockCorrelationId,
        changedAt: new Date('2026-10-29T11:00:00Z'),
      },
    ];

    const mockPayment: Partial<Payment> = {
      id: 'pay-uuid-555',
      orderId: mockOrderId,
      status: PaymentStatus.APPROVED,
      paymentMethod: PaymentMethod.CARD,
      amount: '125.50',
      currency: 'USD',
      externalReference: mockCorrelationId,
      refundReference: null,
      refundIdempotencyKey: null,
      refundReason: null,
      refundFailedReason: null,
      approvedAt: new Date('2026-10-29T10:05:00Z'),
    };

    const mockMovements: Partial<InventoryMovement>[] = [
      {
        id: 'mov-1',
        referenceId: mockOrderId,
        type: MovementType.OUT,
        quantity: 2,
        channel: MovementChannel.ECOMMERCE,
        notes: `Consumo definitivo por checkout e-commerce | CorrelationId: ${mockCorrelationId}`,
        createdAt: new Date('2026-10-29T10:01:00Z'),
      },
    ];

    beforeEach(async () => {
      mockHistoryRepo = {
        findOne: jest.fn(),
        find: jest.fn().mockResolvedValue(mockHistories),
      };

      mockPaymentRepo = {
        findOne: jest.fn().mockResolvedValue(mockPayment),
      };

      mockMovementRepo = {
        find: jest.fn().mockResolvedValue(mockMovements),
      };

      mockManager = {
        getRepository: jest.fn((entity) => {
          if (entity === OrderStatusHistory) return mockHistoryRepo;
          if (entity === Payment) return mockPaymentRepo;
          if (entity === InventoryMovement) return mockMovementRepo;
          return {};
        }),
      };

      mockOrderRepo = {
        manager: mockManager,
        findOne: jest.fn(),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          OrdersService,
          { provide: getRepositoryToken(Order), useValue: mockOrderRepo },
          { provide: getRepositoryToken(Customer), useValue: {} },
          { provide: getRepositoryToken(GuestCustomer), useValue: {} },
          { provide: getRepositoryToken(Branch), useValue: {} },
          { provide: getRepositoryToken(Product), useValue: {} },
          { provide: getRepositoryToken(ProductVariantConfig), useValue: {} },
          { provide: getRepositoryToken(CheckoutIdempotency), useValue: {} },
        ],
      }).compile();

      service = module.get<OrdersService>(OrdersService);
    });

    it('debe reconstruir el ciclo de vida completo de la orden buscando por orderNumber', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce({ ...baseOrder });

      const adminActor = { id: 'admin-1', role: 'ADMIN' };
      const result = await service.getAuditHistory(mockOrderNumber, adminActor);

      expect(mockOrderRepo.findOne).toHaveBeenCalledWith({
        where: { orderNumber: mockOrderNumber },
        relations: ['statusHistory', 'customer', 'guestCustomer'],
      });

      expect(result.orderId).toBe(mockOrderId);
      expect(result.orderNumber).toBe(mockOrderNumber);
      expect(result.currentStatus).toBe(OrderStatus.READY_FOR_PICKUP);
      expect(result.correlationId).toBe(mockCorrelationId);
      expect(result.history).toHaveLength(2);
      expect(result.payment?.status).toBe(PaymentStatus.APPROVED);
      expect(result.inventoryMovements).toHaveLength(1);
      expect(result.inventoryMovements[0].referenceId).toBe(mockOrderId);
    });

    it('debe permitir la consulta mediante UUID interno de la orden', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce({ ...baseOrder });

      const staffActor = { id: 'cajero-1', role: 'CAJERO' };
      const result = await service.getAuditHistory(mockOrderId, staffActor);

      expect(mockOrderRepo.findOne).toHaveBeenCalledWith({
        where: { id: mockOrderId },
        relations: ['statusHistory', 'customer', 'guestCustomer'],
      });
      expect(result.orderId).toBe(mockOrderId);
    });

    it('debe resolver la orden a partir del correlationId cuando no coincide con id ni orderNumber', async () => {
      mockOrderRepo.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...baseOrder });

      mockHistoryRepo.findOne.mockResolvedValueOnce({
        correlationId: mockCorrelationId,
        order: { id: mockOrderId },
      });

      const staffActor = { id: 'bodega-1', role: 'BODEGA' };
      const result = await service.getAuditHistory(
        mockCorrelationId,
        staffActor,
      );

      expect(mockHistoryRepo.findOne).toHaveBeenCalledWith({
        where: { correlationId: mockCorrelationId },
        relations: ['order'],
      });
      expect(result.orderId).toBe(mockOrderId);
      expect(result.correlationId).toBe(mockCorrelationId);
    });

    it('debe enmascarar PII (email, teléfono, DUI) y ocultar IDs internos de personal cuando consulta el cliente', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce({ ...baseOrder });

      const customerActor = { id: mockCustomerId, role: 'CLIENTE' };
      const result = await service.getAuditHistory(
        mockOrderNumber,
        customerActor,
      );

      expect(result.history[0].changedById).toBeNull();
      expect(result.history[0].notes).toContain('d***e@empresa.com');
      expect(result.history[0].notes).toContain('****-4567');

      expect(result.history[1].changedById).toBeNull();
      expect(result.history[1].notes).toContain('01******-8');
      expect(result.history[1].notes).not.toContain('01234567-8');
    });

    it('debe preservar changedById para personal administrativo autorizado', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce({ ...baseOrder });

      const adminActor = { id: 'admin-uuid-1', role: 'ADMIN' };
      const result = await service.getAuditHistory(mockOrderNumber, adminActor);

      expect(result.history[1].changedById).toBe('staff-uuid-999');
      expect(result.history[1].changedByRole).toBe('BODEGA');
    });

    it('debe permitir la visualización al cliente propietario del pedido', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce({ ...baseOrder });

      const ownerActor = { id: mockCustomerId };
      const result = await service.getAuditHistory(mockOrderNumber, ownerActor);

      expect(result.orderId).toBe(mockOrderId);
    });

    it('debe rechazar con ForbiddenException si un cliente ajeno intenta consultar el pedido', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce({ ...baseOrder });

      const attackerActor = { id: 'other-cust-999', role: 'CLIENTE' };
      await expect(
        service.getAuditHistory(mockOrderNumber, attackerActor),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe permitir acceso a pedidos de invitados cuando se proporciona un accessToken criptográfico válido', async () => {
      const rawGuestToken = 'secure-guest-token-123456';
      const tokenHash = crypto
        .createHash('sha256')
        .update(rawGuestToken)
        .digest('hex');

      const guestOrder: Partial<Order> = {
        ...baseOrder,
        customerId: null,
        guestOrderAccessTokenHash: tokenHash,
      };

      mockOrderRepo.findOne.mockResolvedValueOnce(guestOrder);

      const result = await service.getAuditHistory(
        mockOrderNumber,
        undefined,
        rawGuestToken,
      );

      expect(result.orderId).toBe(mockOrderId);
    });

    it('debe rechazar con ForbiddenException a un invitado sin token o con token inválido', async () => {
      const guestOrder: Partial<Order> = {
        ...baseOrder,
        customerId: null,
        guestOrderAccessTokenHash: 'expected-hash',
      };

      mockOrderRepo.findOne.mockResolvedValueOnce(guestOrder);

      await expect(
        service.getAuditHistory(mockOrderNumber, undefined, 'invalid-token'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe lanzar BadRequestException si el identificador está vacío', async () => {
      await expect(
        service.getAuditHistory('', { role: 'ADMIN' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe lanzar NotFoundException si no existe la orden ni registros de correlación', async () => {
      mockOrderRepo.findOne.mockResolvedValue(null);
      mockHistoryRepo.findOne.mockResolvedValue(null);
      mockPaymentRepo.findOne.mockResolvedValue(null);

      await expect(
        service.getAuditHistory('NON_EXISTENT', { role: 'ADMIN' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe rechazar operaciones de edición sobre el historial garantizando inmutabilidad', async () => {
      await expect(service.updateStatusHistory()).rejects.toThrow(
        MethodNotAllowedException,
      );
    });

    it('debe rechazar operaciones de borrado sobre el historial garantizando inmutabilidad', async () => {
      await expect(service.deleteStatusHistory()).rejects.toThrow(
        MethodNotAllowedException,
      );
    });
  });
});

describe('OrderStatusHistorySubscriber', () => {
  let subscriber: OrderStatusHistorySubscriber;

  beforeEach(() => {
    subscriber = new OrderStatusHistorySubscriber();
  });

  it('debe escuchar exclusivamente la entidad OrderStatusHistory', () => {
    expect(subscriber.listenTo()).toBe(OrderStatusHistory);
  });

  it('debe bloquear cualquier actualización lanzando MethodNotAllowedException', () => {
    expect(() => subscriber.beforeUpdate({} as any)).toThrow(
      MethodNotAllowedException,
    );
  });

  it('debe bloquear cualquier borrado físico lanzando MethodNotAllowedException', () => {
    expect(() => subscriber.beforeRemove({} as any)).toThrow(
      MethodNotAllowedException,
    );
  });
});

describe('PiiMaskingUtil', () => {
  it('debe enmascarar correos electrónicos preservando solo el primer y último carácter local', () => {
    expect(maskEmail('diego@empresa.com')).toBe('d***o@empresa.com');
    expect(maskEmail('ab@test.com')).toBe('a***@test.com');
    expect(maskEmail('x@test.com')).toBe('x***@test.com');
    expect(maskEmail(null)).toBe('');
  });

  it('debe enmascarar números telefónicos dejando visibles los últimos 4 dígitos', () => {
    expect(maskPhone('+503 7123-4567')).toBe('****-4567');
    expect(maskPhone('71234567')).toBe('****-4567');
    expect(maskPhone('123')).toBe('****');
  });

  it('debe enmascarar documento de identidad DUI dejando solo primeros 2 y último dígito', () => {
    expect(maskDocument('01234567-8')).toBe('01*****-8');
    expect(maskDocument(null)).toBe('');
  });

  it('debe enmascarar texto libre conteniendo múltiples datos personales sensibles', () => {
    const rawText =
      'Usuario juan.perez@dominio.sv con teléfono +503 7890-1234 y DUI 02345678-9 pagó con tarjeta 4111 1111 1111 1234';
    const masked = maskSensitiveText(rawText);

    expect(masked).toContain('j***z@dominio.sv');
    expect(masked).not.toContain('juan.perez@dominio.sv');
    expect(masked).toContain('****-1234');
    expect(masked).not.toContain('7890-1234');
    expect(masked).toContain('02******-9');
    expect(masked).not.toContain('02345678-9');
    expect(masked).toContain('****-****-****-1234');
  });
});
