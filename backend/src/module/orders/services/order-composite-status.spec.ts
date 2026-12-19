import { NotFoundException } from '@nestjs/common';
import { OrdersService } from '../orders.service';
import { OrderStatus } from '../enums/order-status.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { Order } from '../entities/order.entity';
import { Payment } from '../../payments/entities/payment.entity';

describe('OrdersService - getCompositeStatus', () => {
  let service: OrdersService;
  let mockOrderRepository: any;
  let mockPaymentRepository: any;

  beforeEach(() => {
    mockPaymentRepository = {
      findOne: jest.fn(),
    };

    mockOrderRepository = {
      findOne: jest.fn(),
      manager: {
        getRepository: jest.fn().mockImplementation((entity) => {
          if (entity === Payment || entity?.name === 'Payment') {
            return mockPaymentRepository;
          }
          return {};
        }),
      },
    };

    // Instancia de OrdersService pasando repositorios mockeados mínimos necesarios
    service = new OrdersService(
      mockOrderRepository,
      {} as any, // orderItemRepository
      {} as any, // deliveryRepository
      {} as any, // guestCustomerRepository
      {} as any, // orderStatusHistoryRepository
      {} as any, // customerRepository
      {} as any, // customerAddressRepository
      {} as any, // branchRepository
      {} as any, // productRepository
      {} as any, // checkoutIdempotencyRepository
      {} as any, // inventoryEventsPublisher
      {} as any, // orderEventsPublisher
      {} as any, // orderStateMachine
      {} as any, // cancellationCoordinator
    );
  });

  it('debe exponer estado compuesto de pedido cancelado con reembolso fallido requiriendo intervencion operativa', async () => {
    const mockOrder: Partial<Order> = {
      id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      orderNumber: 'ORD-FAIL-888',
      status: OrderStatus.CANCELLED,
    };

    const mockPayment: Partial<Payment> = {
      id: 'pay-fail-uuid-1',
      orderId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      status: PaymentStatus.REFUND_FAILED,
      amount: '99.50',
      currency: 'USD',
      refundIdempotencyKey: 'idemp-key-888',
      refundFailedReason: 'Error 502 Bad Gateway procesador externo',
    };

    mockOrderRepository.findOne.mockResolvedValue(mockOrder);
    mockPaymentRepository.findOne.mockResolvedValue(mockPayment);

    const result = await service.getCompositeStatus(
      'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    );

    expect(result.orderId).toBe('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11');
    expect(result.orderNumber).toBe('ORD-FAIL-888');
    expect(result.orderStatus).toBe(OrderStatus.CANCELLED);
    expect(result.stockStatus).toBe('RESTORED');
    expect(result.financialStatus).toBe('REFUND_FAILED');
    expect(result.requiresOperationalIntervention).toBe(true);
    expect(result.summary).toContain('reembolso financiero falló');
    expect(result.payment?.refundFailedReason).toBe(
      'Error 502 Bad Gateway procesador externo',
    );
  });

  it('debe exponer estado compuesto limpio cuando el reembolso fue exitoso (REFUNDED)', async () => {
    const mockOrder: Partial<Order> = {
      id: 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
      orderNumber: 'ORD-OK-999',
      status: OrderStatus.CANCELLED,
    };

    const mockPayment: Partial<Payment> = {
      id: 'pay-ok-uuid-2',
      orderId: 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
      status: PaymentStatus.REFUNDED,
      amount: '120.00',
      currency: 'USD',
      refundReference: 'gw_rf_ABC12345',
      refundedAt: new Date('2026-10-29T12:00:00Z'),
    };

    mockOrderRepository.findOne.mockResolvedValue(mockOrder);
    mockPaymentRepository.findOne.mockResolvedValue(mockPayment);

    const result = await service.getCompositeStatus('ORD-OK-999');

    expect(result.orderStatus).toBe(OrderStatus.CANCELLED);
    expect(result.stockStatus).toBe('RESTORED');
    expect(result.financialStatus).toBe('REFUNDED');
    expect(result.requiresOperationalIntervention).toBe(false);
    expect(result.payment?.refundReference).toBe('gw_rf_ABC12345');
  });

  it('debe lanzar NotFoundException si la orden no existe', async () => {
    mockOrderRepository.findOne.mockResolvedValue(null);

    await expect(service.getCompositeStatus('ORD-INEXISTENTE')).rejects.toThrow(
      NotFoundException,
    );
  });
});
