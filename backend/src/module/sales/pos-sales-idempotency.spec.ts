import { createHash } from 'crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  BadRequestException,
  ConflictException,
  ValidationPipe,
} from '@nestjs/common';
import { PosSalesService } from './sales.service';
import { PosSalesController } from './pos-sales.controller';
import { PosCheckoutDto } from './dto/pos-checkout.dto';
import { PosPaymentMethod } from './enums/pos-payment-method.enum';
import { PosItemType } from './enums/pos-item-type.enum';
import { DteType } from './enums/dte-type.enum';
import { PosDomainException } from './exceptions/pos-domain.exception';
import { CheckoutIdempotencyStatus } from '../orders/enums/checkout-idempotency-status.enum';
import { CheckoutIdempotency } from '../orders/entities/checkout-idempotency.entity';
import { CheckoutSource } from '../orders/enums/checkout-source.enum';
import { PosTaxCalculationService } from './services/pos-tax-calculation.service';
import { PosCashCalculationService } from './services/pos-cash-calculation.service';
import { ServiceStatus } from '../services/enums/service-status.enum';
import { Sale } from './entities/sale.entity';
import { SaleDetail } from './entities/sale-detail.entity';
import { SalePayment } from './entities/sale-payment.entity';
import { PosService } from '../services/entities/pos-service.entity';
import { Customer } from '../customers/entities/customer.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { PosCartLineValidator } from '../products/validators/pos-cart-line.validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { UsersService } from '../users/users.service';

describe('POS Security, Idempotency and Mass Assignment Specification', () => {
  let service: PosSalesService;
  let controller: PosSalesController;

  const mockQueryRunner = {
    connect: jest.fn().mockResolvedValue(undefined),
    startTransaction: jest.fn().mockResolvedValue(undefined),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    manager: {
      findOne: jest.fn(),
      save: jest.fn(),
      create: jest.fn((entity, data) => ({ ...data })),
      delete: jest.fn(),
      createQueryBuilder: jest.fn(),
    },
  };

  const mockDataSource = {
    manager: mockQueryRunner.manager,
    createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
  };

  const mockPosTaxCalculationService = {
    calculatePosTotals: jest.fn(),
  };

  const mockPosCartLineValidator = {
    validateLines: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PosSalesController],
      providers: [
        PosSalesService,
        PosTaxCalculationService,
        PosCashCalculationService,
        { provide: getRepositoryToken(Sale), useValue: {} },
        { provide: getRepositoryToken(SaleDetail), useValue: {} },
        { provide: getRepositoryToken(SalePayment), useValue: {} },
        { provide: getRepositoryToken(PosService), useValue: {} },
        { provide: getRepositoryToken(Customer), useValue: {} },
        { provide: getRepositoryToken(Inventory), useValue: {} },
        { provide: getRepositoryToken(InventoryDetail), useValue: {} },
        { provide: getRepositoryToken(InventoryMovement), useValue: {} },
        { provide: PosCartLineValidator, useValue: mockPosCartLineValidator },
        { provide: DataSource, useValue: mockDataSource },
        { provide: UsersService, useValue: { findOne: jest.fn() } },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    service = module.get<PosSalesService>(PosSalesService);
    controller = module.get<PosSalesController>(PosSalesController);
  });

  describe('1. Idempotency Key Atomic Support', () => {
    const validDto: PosCheckoutDto = {
      items: [
        {
          itemType: PosItemType.PRODUCT,
          productId: '123e4567-e89b-12d3-a456-426614174001',
          variantId: '123e4567-e89b-12d3-a456-426614174002',
          quantity: 2,
        },
      ],
      paymentMethod: PosPaymentMethod.CASH,
      amountReceived: 100,
      dteType: DteType.FACTURA,
    };

    const idempotencyKey = '123e4567-e89b-42d3-a456-426614174999';

    it('acepta Idempotency-Key o alias x-idempotency-key y rechaza UUID inválido o headers contradictorios sin tocar BD', async () => {
      await expect(
        service.processCheckout(
          validDto,
          'user-1',
          ['pos:checkout'],
          'not-a-uuid',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(mockDataSource.manager.findOne).not.toHaveBeenCalled();

      await expect(
        controller.checkout(
          validDto,
          '123e4567-e89b-42d3-a456-426614174111',
          '123e4567-e89b-42d3-a456-426614174222',
          { id: 'user-1', permissions: ['pos:checkout'] },
        ),
      ).rejects.toThrow(BadRequestException);

      const expectedHash = PosSalesService.buildPosRequestHash(
        validDto,
        'user-1',
      );
      mockQueryRunner.manager.findOne.mockResolvedValueOnce({
        key: idempotencyKey,
        requestHash: expectedHash,
        source: null,
        cartSnapshot: { operation: 'POS_CHECKOUT', actorId: 'user-1' },
        status: CheckoutIdempotencyStatus.COMPLETED,
        expiresAt: new Date(Date.now() + 60000),
        response: {
          id: 'sale-alias-1',
          totalAmount: 80,
          summary: { total: 80 },
        },
      });

      const aliasRes = await controller.checkout(
        validDto,
        undefined,
        idempotencyKey,
        { id: 'user-1', permissions: ['pos:checkout'] },
      );
      expect(aliasRes.data.id).toBe('sale-alias-1');
      expect(aliasRes.data.change).toBe(20);
    });

    it('en replay recalcula change en memoria sin tocar inventario y el JSONB persistido excluye amountReceived y change', async () => {
      const cashDto: PosCheckoutDto = {
        items: [
          {
            itemType: PosItemType.SERVICE,
            serviceId: 'serv-1',
            unitPrice: 39.1,
            quantity: 1,
          },
        ],
        paymentMethod: PosPaymentMethod.CASH,
        amountReceived: 50,
        dteType: DteType.FACTURA,
      };

      const savedIdempotencyRecords: any[] = [];
      mockQueryRunner.manager.findOne.mockImplementation(
        async (entity: any) => {
          if (entity === PosService) {
            return {
              id: 'serv-1',
              name: 'Servicio',
              status: ServiceStatus.ACTIVE,
              deletedAt: null,
            };
          }
          return null;
        },
      );
      mockQueryRunner.manager.save.mockImplementation(
        async (entity: any, data: any) => {
          if (entity === CheckoutIdempotency) {
            savedIdempotencyRecords.push(JSON.parse(JSON.stringify(data)));
          }
          if (Array.isArray(data)) {
            return data.map((i, idx) => ({ id: `det-${idx}`, ...i }));
          }
          return { id: data.id ?? 'sale-persisted-1', ...data };
        },
      );

      const firstRes = await service.processCheckout(
        cashDto,
        'user-1',
        ['pos:checkout'],
        idempotencyKey,
      );
      expect(firstRes.amountReceived).toBe(50);
      expect(firstRes.change).toBe(10.9);

      const completedRecord = savedIdempotencyRecords.find(
        (r) => r.status === CheckoutIdempotencyStatus.COMPLETED,
      );
      expect(completedRecord).toBeDefined();
      expect(completedRecord.response.amountReceived).toBeUndefined();
      expect(completedRecord.response.change).toBeUndefined();

      jest.clearAllMocks();
      mockQueryRunner.manager.findOne.mockResolvedValueOnce({
        key: idempotencyKey,
        requestHash: PosSalesService.buildPosRequestHash(cashDto, 'user-1'),
        source: null,
        cartSnapshot: { operation: 'POS_CHECKOUT', actorId: 'user-1' },
        status: CheckoutIdempotencyStatus.COMPLETED,
        expiresAt: new Date(Date.now() + 60000),
        response: completedRecord.response,
      });

      const replayRes = await service.processCheckout(
        cashDto,
        'user-1',
        ['pos:checkout'],
        idempotencyKey,
      );
      expect(replayRes.id).toBe('sale-persisted-1');
      expect(replayRes.amountReceived).toBe(50);
      expect(replayRes.change).toBe(10.9);
      expect(mockPosCartLineValidator.validateLines).not.toHaveBeenCalled();
      expect(mockQueryRunner.startTransaction).not.toHaveBeenCalled();
    });

    it('debe lanzar ConflictException si se reutiliza la clave con distinto amountReceived, distinto payload, distinto actor o flujo Ecommerce', async () => {
      const expectedHash = PosSalesService.buildPosRequestHash(
        validDto,
        'user-1',
      );

      mockQueryRunner.manager.findOne.mockResolvedValueOnce({
        key: idempotencyKey,
        requestHash: expectedHash,
        source: null,
        cartSnapshot: { operation: 'POS_CHECKOUT', actorId: 'user-1' },
        status: CheckoutIdempotencyStatus.COMPLETED,
        expiresAt: new Date(Date.now() + 60000),
        response: { id: 'sale-1', totalAmount: 80 },
      });

      await expect(
        service.processCheckout(
          { ...validDto, amountReceived: 120 },
          'user-1',
          ['pos:checkout'],
          idempotencyKey,
        ),
      ).rejects.toThrow(ConflictException);

      mockQueryRunner.manager.findOne.mockResolvedValueOnce({
        key: idempotencyKey,
        requestHash: expectedHash,
        source: null,
        cartSnapshot: { operation: 'POS_CHECKOUT', actorId: 'user-1' },
        status: CheckoutIdempotencyStatus.COMPLETED,
        expiresAt: new Date(Date.now() + 60000),
        response: { id: 'sale-1', totalAmount: 80 },
      });

      await expect(
        service.processCheckout(
          validDto,
          'user-2',
          ['pos:checkout'],
          idempotencyKey,
        ),
      ).rejects.toThrow(ConflictException);

      mockQueryRunner.manager.findOne.mockResolvedValueOnce({
        key: idempotencyKey,
        requestHash: expectedHash,
        source: CheckoutSource.CART,
        status: CheckoutIdempotencyStatus.COMPLETED,
        expiresAt: new Date(Date.now() + 60000),
        response: { id: 'order-1' },
      });

      await expect(
        service.processCheckout(
          validDto,
          'user-1',
          ['pos:checkout'],
          idempotencyKey,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('maneja concurrencia 23505 (CHECKOUT_ALREADY_PROCESSING y relectura si completó) y libera QueryRunner ante fallo en reserva', async () => {
      mockQueryRunner.manager.findOne.mockResolvedValueOnce(null);
      mockQueryRunner.manager.save.mockRejectedValueOnce({ code: '23505' });
      mockQueryRunner.manager.findOne.mockResolvedValueOnce({
        key: idempotencyKey,
        requestHash: PosSalesService.buildPosRequestHash(validDto, 'user-1'),
        source: null,
        cartSnapshot: { operation: 'POS_CHECKOUT', actorId: 'user-1' },
        status: CheckoutIdempotencyStatus.PROCESSING,
        expiresAt: new Date(Date.now() + 60000),
      });

      try {
        await service.processCheckout(
          validDto,
          'user-1',
          ['pos:checkout'],
          idempotencyKey,
        );
        fail('Debió lanzar CHECKOUT_ALREADY_PROCESSING');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err.getResponse()).toMatchObject({
          code: 'CHECKOUT_ALREADY_PROCESSING',
        });
      }
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();

      jest.clearAllMocks();
      const expectedHash = PosSalesService.buildPosRequestHash(
        validDto,
        'user-1',
      );
      mockQueryRunner.manager.findOne.mockResolvedValueOnce(null);
      mockQueryRunner.manager.save.mockRejectedValueOnce({ code: '23505' });
      mockQueryRunner.manager.findOne.mockResolvedValueOnce({
        key: idempotencyKey,
        requestHash: expectedHash,
        source: null,
        cartSnapshot: { operation: 'POS_CHECKOUT', actorId: 'user-1' },
        status: CheckoutIdempotencyStatus.COMPLETED,
        expiresAt: new Date(Date.now() + 60000),
        response: {
          id: 'sale-race-win',
          totalAmount: 75,
          summary: { total: 75 },
        },
      });

      const raceReplay = await service.processCheckout(
        validDto,
        'user-1',
        ['pos:checkout'],
        idempotencyKey,
      );
      expect(raceReplay.id).toBe('sale-race-win');
      expect(raceReplay.change).toBe(25);
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();

      jest.clearAllMocks();
      mockQueryRunner.manager.findOne.mockResolvedValueOnce(null);
      mockPosCartLineValidator.validateLines.mockRejectedValueOnce(
        PosDomainException.insufficientStock('Stock insuficiente'),
      );
      mockQueryRunner.manager.save.mockResolvedValueOnce({ id: 'idem-temp' });

      await expect(
        service.processCheckout(
          validDto,
          'user-1',
          ['pos:checkout'],
          idempotencyKey,
        ),
      ).rejects.toThrow(ConflictException);

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });
  });

  describe('2. Mass Assignment Protection', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    it('debe rechazar intentos de mass assignment con campos calculados (price, total, tax, stock)', async () => {
      const maliciousPayload = {
        items: [
          {
            itemType: PosItemType.PRODUCT,
            productId: '123e4567-e89b-42d3-a456-426614174001',
            quantity: 1,
            price: 0.01,
          },
        ],
        paymentMethod: PosPaymentMethod.CASH,
        amountReceived: 10,
        dteType: DteType.FACTURA,
        subtotal: 0.01,
        total: 0.01,
      };

      await expect(
        pipe.transform(maliciousPayload, {
          type: 'body',
          metatype: PosCheckoutDto,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('3. Standardized Domain Exception Catalog', () => {
    it('debe generar excepciones tipadas de dominio con códigos estructurados', () => {
      expect(
        PosDomainException.notFound('No encontrado').getResponse(),
      ).toEqual({
        code: 'NOT_FOUND',
        message: 'No encontrado',
      });

      expect(
        PosDomainException.invalidQuantity('Cantidad inválida').getResponse(),
      ).toEqual({
        code: 'INVALID_QUANTITY',
        message: 'Cantidad inválida',
      });

      expect(
        PosDomainException.insufficientStock(
          'Stock insuficiente',
        ).getResponse(),
      ).toEqual({
        code: 'INSUFFICIENT_STOCK',
        message: 'Stock insuficiente',
      });

      expect(
        PosDomainException.nonSellable('Producto no vendible').getResponse(),
      ).toEqual({
        code: 'NON_SELLABLE',
        message: 'Producto no vendible',
      });

      expect(
        PosDomainException.invalidDte('DTE inválido').getResponse(),
      ).toEqual({
        code: 'INVALID_DTE',
        message: 'DTE inválido',
      });

      expect(
        PosDomainException.insufficientPayment(
          'Pago insuficiente',
        ).getResponse(),
      ).toEqual({
        code: 'INSUFFICIENT_PAYMENT',
        message: 'Pago insuficiente',
      });
    });
  });
});
