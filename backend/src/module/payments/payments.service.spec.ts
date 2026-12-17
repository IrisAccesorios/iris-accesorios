import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { Payment } from './entities/payment.entity';
import { Order } from '../orders/entities/order.entity';
import { PaymentMethod } from './enums/payment-method.enum';
import { PaymentTransitionOrigin } from './wompi/domain/wompi-domain.contracts';
import { PaymentStatus } from './enums/payment-status.enum';
import { ReconciliationAction } from './dto/reconcile-payment.dto';

describe('PaymentsService', () => {
  let service: PaymentsService;

  const mockOrder = {
    id: 'order-uuid-1',
    totalAmount: '150.00',
  };

  const mockPayment = {
    id: 'payment-uuid-1',
    orderId: 'order-uuid-1',
    paymentMethod: PaymentMethod.CARD,
    status: PaymentStatus.PENDING,
    amount: '150.00',
    currency: 'USD',
  };

  const mockPaymentRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    manager: {
      transaction: jest.fn().mockImplementation(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockImplementation((entityClass, options) => {
            if (entityClass === Order) {
              if (options.where.id === 'order-uuid-1') return mockOrder;
              return null;
            }
            if (entityClass === Payment) {
              if (options.where.orderId === 'order-uuid-1') return null;
              if (options.where.id === 'payment-uuid-1')
                return { ...mockPayment };
              return null;
            }
            return null;
          }),
          create: jest.fn().mockImplementation((entityClass, data) => data),
          save: jest.fn().mockImplementation(async (entityClass, data) => data),
        };
        return cb(mockManager);
      }),
    },
  };

  const mockOrderRepo = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        { provide: getRepositoryToken(Payment), useValue: mockPaymentRepo },
        { provide: getRepositoryToken(Order), useValue: mockOrderRepo },
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);
    jest.clearAllMocks();
  });

  describe('createPayment', () => {
    it('should create a payment successfully in PENDING status with correct order total amount', async () => {
      const dto = {
        orderId: 'order-uuid-1',
        paymentMethod: PaymentMethod.CARD,
        currency: 'USD',
      };

      const result = await service.createPayment(dto);

      expect(result).toBeDefined();
      expect(result.amount).toBe(mockOrder.totalAmount);
      expect(result.status).toBe(PaymentStatus.PENDING);
    });

    it('should throw NotFoundException if order does not exist', async () => {
      const dto = {
        orderId: 'non-existing-order-uuid',
        paymentMethod: PaymentMethod.CARD,
      };

      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue(null),
        };
        return cb(mockManager);
      });

      await expect(service.createPayment(dto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw ConflictException if a payment already exists for the order', async () => {
      const dto = {
        orderId: 'order-uuid-1',
        paymentMethod: PaymentMethod.CARD,
      };

      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockImplementation((entityClass) => {
            if (entityClass === Order) return mockOrder;
            if (entityClass === Payment) return mockPayment;
            return null;
          }),
        };
        return cb(mockManager);
      });

      await expect(service.createPayment(dto)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('processCardPayment', () => {
    it('should transition a pending payment to APPROVED on success', async () => {
      const dto = {
        cardLastFour: '1234',
        cardBrand: 'Visa',
        transactionId: 'txn_123',
        responseCode: '00',
      };

      const result = await service.processCardPayment('payment-uuid-1', dto);

      expect(result.status).toBe(PaymentStatus.APPROVED);
      expect(result.approvedAt).toBeDefined();
      expect(result.cardLastFour).toBe('1234');
    });

    it('should transition a pending payment to FAILED if responseCode is not 00', async () => {
      const dto = {
        cardLastFour: '4321',
        cardBrand: 'Visa',
        transactionId: 'txn_123',
        responseCode: '05',
      };

      const result = await service.processCardPayment('payment-uuid-1', dto);

      expect(result.status).toBe(PaymentStatus.FAILED);
      expect(result.failedAt).toBeDefined();
    });

    it('should throw BadRequestException if trying to process a payment that is not PENDING', async () => {
      const dto = {
        cardLastFour: '4321',
        cardBrand: 'Visa',
      };

      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.APPROVED,
          }),
        };
        return cb(mockManager);
      });

      await expect(
        service.processCardPayment('payment-uuid-1', dto),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if trying to process a WOMPI payment via legacy processCardPayment', async () => {
      const dto = {
        cardLastFour: '4321',
        cardBrand: 'Visa',
      };

      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            paymentMethod: PaymentMethod.WOMPI,
            status: PaymentStatus.PENDING,
          }),
        };
        return cb(mockManager);
      });

      await expect(
        service.processCardPayment('payment-uuid-1', dto),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('requestRefund (Formal Gateway Refund)', () => {
    it('debe registrar formalmente la solicitud en REFUND_PENDING sin simular reembolso completado', async () => {
      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.APPROVED,
          }),
          save: jest.fn().mockImplementation(async (c, data) => data),
        };
        return cb(mockManager);
      });

      const result = await service.requestRefund('payment-uuid-1', {
        reason: 'Cancelacion previa al despacho',
        idempotencyKey: 'idemp-refund-100',
      });

      expect(result.gatewayStatus).toBe('PENDING');
      expect(result.payment.status).toBe(PaymentStatus.REFUND_PENDING);
      expect(result.payment.refundIdempotencyKey).toBe('idemp-refund-100');
      expect(result.payment.refundReference).toBeNull();
      expect(result.payment.refundedAt).toBeNull();
    });

    it('debe registrar REFUND_FAILED si la pasarela rechaza la devolucion monetaria', async () => {
      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.APPROVED,
          }),
          save: jest.fn().mockImplementation(async (c, data) => data),
        };
        return cb(mockManager);
      });

      const result = await service.requestRefund('payment-uuid-1', {
        reason: 'Cliente anula pedido',
        simulateGateway: 'FAIL',
      });

      expect(result.gatewayStatus).toBe('FAILED');
      expect(result.payment.status).toBe(PaymentStatus.REFUND_FAILED);
      expect(result.payment.refundFailedReason).toContain(
        'Pasarela bancaria rechazó',
      );
    });

    it('debe permanecer en REFUND_PENDING si la pasarela requiere liquidacion asincrona', async () => {
      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.APPROVED,
          }),
          save: jest.fn().mockImplementation(async (c, data) => data),
        };
        return cb(mockManager);
      });

      const result = await service.requestRefund('payment-uuid-1', {
        simulateGateway: 'PENDING',
      });

      expect(result.gatewayStatus).toBe('PENDING');
      expect(result.payment.status).toBe(PaymentStatus.REFUND_PENDING);
    });

    it('debe ser estrictamente idempotente si el pago ya se encuentra REFUNDED', async () => {
      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.REFUNDED,
            refundReference: 'gw_existing_123',
          }),
          save: jest.fn(),
        };
        return cb(mockManager);
      });

      const result = await service.requestRefund('payment-uuid-1', {
        reason: 'Reintento de llamada de reembolso',
      });

      expect(result.gatewayStatus).toBe('APPROVED');
      expect(result.payment.status).toBe(PaymentStatus.REFUNDED);
      expect(result.message).toContain('idempotente');
    });

    it('debe rechazar solicitud de reembolso si el pago no estaba APPROVED', async () => {
      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.PENDING,
          }),
        };
        return cb(mockManager);
      });

      await expect(
        service.requestRefund('payment-uuid-1', { reason: 'No aprobado aun' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('reconcilePayment (Operations Reconciliation Support)', () => {
    it('debe permitir conciliacion manual con referencia bancaria para pagos en REFUND_FAILED', async () => {
      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.REFUND_FAILED,
            refundFailedReason: 'Error 502 anterior',
          }),
          save: jest.fn().mockImplementation(async (c, data) => data),
        };
        return cb(mockManager);
      });

      const result = await service.reconcilePayment('payment-uuid-1', {
        action: ReconciliationAction.MANUAL_REFUND,
        manualReference: 'BANK-TRANSFER-TX-999',
        notes: 'Transferencia directa realizada via call center',
      });

      expect(result.status).toBe(PaymentStatus.REFUNDED);
      expect(result.refundReference).toBe('BANK-TRANSFER-TX-999');
      expect(result.refundFailedReason).toBeNull();
      expect(result.refundedAt).toBeDefined();
    });

    it('debe rechazar MANUAL_REFUND si no se especifica manualReference', async () => {
      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.REFUND_FAILED,
          }),
        };
        return cb(mockManager);
      });

      await expect(
        service.reconcilePayment('payment-uuid-1', {
          action: ReconciliationAction.MANUAL_REFUND,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe permitir reintento RETRY_GATEWAY desde REFUND_FAILED pasando a REFUND_PENDING trazable sin fabricar referencia falsa', async () => {
      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.REFUND_FAILED,
          }),
          save: jest.fn().mockImplementation(async (c, data) => data),
        };
        return cb(mockManager);
      });

      const result = await service.reconcilePayment('payment-uuid-1', {
        action: ReconciliationAction.RETRY_GATEWAY,
        notes:
          'Reintento automatico tras recuperacion de conexion con procesador',
      });

      expect(result.status).toBe(PaymentStatus.REFUND_PENDING);
      expect(result.refundReference).toBeNull();
    });

    it('debe rechazar conciliacion si el pago se encuentra en estado terminal APPROVED', async () => {
      mockPaymentRepo.manager.transaction.mockImplementationOnce(async (cb) => {
        const mockManager = {
          findOne: jest.fn().mockResolvedValue({
            ...mockPayment,
            status: PaymentStatus.APPROVED,
          }),
        };
        return cb(mockManager);
      });

      await expect(
        service.reconcilePayment('payment-uuid-1', {
          action: ReconciliationAction.RETRY_GATEWAY,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getPendingReconciliations', () => {
    it('debe listar pagos en estado REFUND_PENDING y REFUND_FAILED', async () => {
      const pendingList = [
        { id: 'pay-1', status: PaymentStatus.REFUND_PENDING },
        { id: 'pay-2', status: PaymentStatus.REFUND_FAILED },
      ];
      mockPaymentRepo.find.mockResolvedValueOnce(pendingList);

      const result = await service.getPendingReconciliations();

      expect(result).toHaveLength(2);
      expect(mockPaymentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: [
            { status: PaymentStatus.REFUND_PENDING },
            { status: PaymentStatus.REFUND_FAILED },
          ],
        }),
      );
    });
  });

  describe('validateTransition', () => {
    it('should prevent transitions from APPROVED back to PENDING', () => {
      expect(() =>
        service.validateTransition(
          PaymentStatus.APPROVED,
          PaymentStatus.PENDING,
        ),
      ).toThrow(BadRequestException);
    });

    it('should allow refunding an APPROVED payment to REFUND_PENDING and REFUNDED', () => {
      expect(() =>
        service.validateTransition(
          PaymentStatus.APPROVED,
          PaymentStatus.REFUND_PENDING,
        ),
      ).not.toThrow();

      expect(() =>
        service.validateTransition(
          PaymentStatus.REFUND_PENDING,
          PaymentStatus.REFUNDED,
        ),
      ).not.toThrow();
    });

    it('should allow transitioning from REFUND_FAILED to REFUND_PENDING (retry)', () => {
      expect(() =>
        service.validateTransition(
          PaymentStatus.REFUND_FAILED,
          PaymentStatus.REFUND_PENDING,
        ),
      ).not.toThrow();
    });

    it('should prevent mutating terminal state REFUNDED', () => {
      expect(() =>
        service.validateTransition(
          PaymentStatus.REFUNDED,
          PaymentStatus.PENDING,
        ),
      ).toThrow(BadRequestException);
    });
  });

  describe('BE-WOMPI-20: Blindaje de métodos heredados contra WOMPI', () => {
    it('rechaza processCardPayment, reconcilePayment, requestRefund y markAsRefunded para pagos WOMPI sin mutar en BD', async () => {
      const wompiPayment = {
        ...mockPayment,
        id: 'pay-wmp-legacy',
        paymentMethod: PaymentMethod.WOMPI,
        status: PaymentStatus.PENDING,
      };
      const mockSave = jest.fn();

      mockPaymentRepo.manager.transaction.mockImplementation(async (cb) =>
        cb({
          findOne: jest.fn().mockResolvedValue(wompiPayment),
          save: mockSave,
        }),
      );

      await expect(
        service.processCardPayment('pay-wmp-legacy', { responseCode: '00' }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.reconcilePayment('pay-wmp-legacy', {
          action: ReconciliationAction.MANUAL_REFUND,
          manualReference: 'REF-1',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.requestRefund('pay-wmp-legacy', { simulateGateway: 'SUCCESS' }),
      ).rejects.toThrow(BadRequestException);

      await expect(service.markAsRefunded('pay-wmp-legacy')).rejects.toThrow(
        BadRequestException,
      );

      expect(mockSave).not.toHaveBeenCalled();
    });

    it('rechaza markAsApproved para WOMPI sin evidencia bancaria verificada y lo permite solo con evidencia verificada', async () => {
      const wompiPayment = {
        ...mockPayment,
        id: 'pay-wmp-app',
        paymentMethod: PaymentMethod.WOMPI,
        status: PaymentStatus.PENDING,
      };
      const mockSave = jest.fn().mockImplementation(async (_c, d) => d);

      mockPaymentRepo.manager.transaction.mockImplementation(async (cb) =>
        cb({
          findOne: jest.fn().mockResolvedValue({ ...wompiPayment }),
          save: mockSave,
        }),
      );

      await expect(
        service.markAsApproved('pay-wmp-app', { transactionId: 'manual-tx' }),
      ).rejects.toThrow(ForbiddenException);
      expect(mockSave).not.toHaveBeenCalled();

      const approved = await service.markAsApproved(
        'pay-wmp-app',
        { transactionId: 'wmp-tx-verified-1' },
        undefined,
        {
          source: PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API,
          provider: 'WOMPI' as any,
          transactionId: 'wmp-tx-verified-1',
          authorizationCode: 'AUTH-001',
          verifiedAmountCents: 4400,
          currency: 'USD',
          isProduction: false,
          verifiedAt: new Date(),
        },
      );
      expect(approved.status).toBe(PaymentStatus.APPROVED);
      expect(mockSave).toHaveBeenCalledTimes(1);
    });
  });
});
