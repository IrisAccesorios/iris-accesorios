import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { InventoryAvailabilityService } from '../services/inventory-availability.service';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { Inventory } from '../entities/inventory.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { ReservationStatus } from '../enums/reservation-status.enum';
import { InventoryEventsPublisherService } from '../services/inventory-events-publisher.service';
import { DataSource } from 'typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { InventoryService } from '../inventory.service';
import { InventoryRepository } from '../repositories/inventory.repository';
import { InventoryDetailRepository } from '../repositories/inventory-detail.repository';
import { AdjustStockDto } from '../dto/adjust-stock.dto';
import { MovementType } from '../enums/movement-type.enum';

import { InventoryMovement } from '../entities/inventory-movement.entity';
import { Product } from '../../products/entities/product.entity';

describe('BE-FIX-INV-07: Reconciliación y Sincronización Determinista de Inventory.reserved', () => {
  let availabilityService: InventoryAvailabilityService;
  let inventoryService: InventoryService;
  let mockReservationRepo: any;
  let mockDetailRepo: any;
  let mockVariantConfigRepo: any;
  let mockDataSource: any;
  let mockEventsPublisher: any;
  let mockInventoryRepo: any;
  let mockInventoryDetailRepo: any;
  let mockMovementRepo: any;
  let mockProductRepo: any;

  beforeEach(async () => {
    mockReservationRepo = {
      find: jest.fn(),
      save: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    mockDetailRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      save: jest.fn(),
    };

    mockVariantConfigRepo = {
      findOne: jest.fn(),
    };

    mockEventsPublisher = {
      publishAvailabilityUpdated: jest.fn(),
      publishInventoryStockEvent: jest.fn(),
    };

    mockDataSource = {
      transaction: jest.fn(),
      manager: {
        transaction: jest.fn(),
        findOne: jest.fn(),
        save: jest.fn(),
        create: jest.fn(),
      },
    };

    mockInventoryRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    mockInventoryDetailRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
    };

    mockMovementRepo = {
      create: jest.fn(),
      save: jest.fn(),
    };

    mockProductRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryAvailabilityService,
        InventoryService,
        {
          provide: getRepositoryToken(InventoryReservation),
          useValue: mockReservationRepo,
        },
        {
          provide: getRepositoryToken(InventoryDetail),
          useValue: mockDetailRepo,
        },
        {
          provide: getRepositoryToken(InventoryMovement),
          useValue: mockMovementRepo,
        },
        {
          provide: getRepositoryToken(Product),
          useValue: mockProductRepo,
        },
        {
          provide: getRepositoryToken(ProductVariantConfig),
          useValue: mockVariantConfigRepo,
        },
        {
          provide: InventoryRepository,
          useValue: mockInventoryRepo,
        },
        {
          provide: InventoryDetailRepository,
          useValue: mockInventoryDetailRepo,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
        {
          provide: InventoryEventsPublisherService,
          useValue: mockEventsPublisher,
        },
      ],
    }).compile();

    availabilityService = module.get<InventoryAvailabilityService>(
      InventoryAvailabilityService,
    );
    inventoryService = module.get<InventoryService>(InventoryService);
  });

  describe('Fase RED: Pruebas unitarias de reconciliación y detección de drift', () => {
    it('debe reconciliar exitosamente Inventory.reserved sumando únicamente reservas ACTIVE y vigentes', async () => {
      const now = new Date('2026-10-27T12:00:00Z');
      const inventoryId = '11111111-1111-4111-8111-111111111111';

      const existingInventory: any = {
        id: inventoryId,
        productId: 'prod-1',
        stock: 50,
        reserved: 0, // Desincronizado en 0
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(existingInventory),
                getMany: jest.fn().mockResolvedValue([existingInventory]),
              };
            }
            if (cls === InventoryReservation) {
              return {
                select: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getRawOne: jest.fn().mockResolvedValue({ totalReserved: '5' }),
              };
            }
            return {
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }),
          findOne: jest.fn().mockResolvedValue(existingInventory),
          save: jest
            .fn()
            .mockImplementation((cls: any, entity: any) =>
              Promise.resolve(entity || cls),
            ),
        };
        return cb(fakeTx);
      });

      const result = await availabilityService.reconcileReservedStock({
        inventoryId,
        now,
      });

      expect(result.totalEvaluated).toBe(1);
      expect(result.totalReconciled).toBe(1);
      expect(result.totalDriftDetected).toBe(1);
      expect(result.items[0].expectedReserved).toBe(5);
      expect(result.items[0].previousReserved).toBe(0);
      expect(result.items[0].drift).toBe(5); // expected - previous
      expect(existingInventory.reserved).toBe(5);
      // El stock físico no debe sufrir ninguna alteración
      expect(existingInventory.stock).toBe(50);
    });

    it('debe excluir de la suma las reservas vencidas, canceladas, liberadas o consumidas', async () => {
      const now = new Date('2026-10-27T12:00:00Z');
      const inventoryId = '22222222-2222-4222-8222-222222222222';

      const existingInventory: any = {
        id: inventoryId,
        productId: 'prod-2',
        stock: 20,
        reserved: 8, // Desfase previo
      };

      let capturedQueryBuilderWhereParams: any = {};

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(existingInventory),
                getMany: jest.fn().mockResolvedValue([existingInventory]),
              };
            }
            if (cls === InventoryReservation) {
              return {
                select: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest
                  .fn()
                  .mockImplementation((clause: string, params: any) => {
                    capturedQueryBuilderWhereParams = {
                      ...capturedQueryBuilderWhereParams,
                      ...params,
                    };
                    return fakeTx.createQueryBuilder(cls);
                  }),
                getRawOne: jest.fn().mockResolvedValue({ totalReserved: '2' }), // Solo 2 vigentes
              };
            }
            return { where: jest.fn().mockReturnThis() };
          }),
          findOne: jest.fn().mockResolvedValue(existingInventory),
          save: jest
            .fn()
            .mockImplementation((cls: any, e: any) =>
              Promise.resolve(e || cls),
            ),
        };
        return cb(fakeTx);
      });

      const result = await availabilityService.reconcileReservedStock({
        inventoryId,
        now,
      });

      expect(result.items[0].expectedReserved).toBe(2);
      expect(existingInventory.reserved).toBe(2);
      expect(capturedQueryBuilderWhereParams.activeStatus).toBe(
        ReservationStatus.ACTIVE,
      );
    });

    it('debe registrar y alertar estructuradamente cuando se detecte drift (drift = expected - actual)', async () => {
      const now = new Date('2026-10-27T12:00:00Z');
      const inventoryId = '33333333-3333-4333-8333-333333333333';

      const existingInventory: any = {
        id: inventoryId,
        productId: 'prod-3',
        stock: 30,
        reserved: 12,
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(existingInventory),
                getMany: jest.fn().mockResolvedValue([existingInventory]),
              };
            }
            if (cls === InventoryReservation) {
              return {
                select: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getRawOne: jest.fn().mockResolvedValue({ totalReserved: '4' }), // 12 vs 4 -> drift = -8
              };
            }
            return {};
          }),
          findOne: jest.fn().mockResolvedValue(existingInventory),
          save: jest
            .fn()
            .mockImplementation((cls: any, e: any) =>
              Promise.resolve(e || cls),
            ),
        };
        return cb(fakeTx);
      });

      const driftReport = await availabilityService.detectReservedStockDrift({
        inventoryId,
        now,
      });

      expect(driftReport.hasDrift).toBe(true);
      expect(driftReport.divergentInventories.length).toBe(1);
      expect(driftReport.divergentInventories[0].actualReserved).toBe(12);
      expect(driftReport.divergentInventories[0].expectedReserved).toBe(4);
      expect(driftReport.divergentInventories[0].drift).toBe(-8);
    });

    it('debe rechazar entradas inválidas (UUID malformado o inventario inexistente)', async () => {
      await expect(
        availabilityService.reconcileReservedStock({
          inventoryId: 'invalid-not-a-uuid',
        }),
      ).rejects.toThrow(BadRequestException);

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(null),
          }),
          findOne: jest.fn().mockResolvedValue(null),
        };
        return cb(fakeTx);
      });

      await expect(
        availabilityService.reconcileReservedStock({
          inventoryId: '44444444-4444-4444-8444-444444444444',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe bloquear cualquier intento de mutación manual arbitraria de reserved en adjustStock', async () => {
      const maliciousDto: any = {
        inventoryDetailId: '55555555-5555-4555-8555-555555555555',
        quantity: 10,
        type: MovementType.IN,
        reserved: 99, // Intento de mutar el contador de reservas
      };

      await expect(
        inventoryService.adjust(
          maliciousDto as AdjustStockDto,
          'admin-user-id',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe comportarse de forma estrictamente idempotente en reintentos consecutivos', async () => {
      const now = new Date('2026-10-27T12:00:00Z');
      const inventoryId = '66666666-6666-4666-8666-666666666666';

      const inventory: any = {
        id: inventoryId,
        productId: 'prod-6',
        stock: 15,
        reserved: 5, // Ya sincronizado
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(inventory),
                getMany: jest.fn().mockResolvedValue([inventory]),
              };
            }
            if (cls === InventoryReservation) {
              return {
                select: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getRawOne: jest.fn().mockResolvedValue({ totalReserved: '5' }),
              };
            }
            return {};
          }),
          findOne: jest.fn().mockResolvedValue(inventory),
          save: jest
            .fn()
            .mockImplementation((cls: any, e: any) =>
              Promise.resolve(e || cls),
            ),
        };
        return cb(fakeTx);
      });

      const firstRun = await availabilityService.reconcileReservedStock({
        inventoryId,
        now,
      });
      const secondRun = await availabilityService.reconcileReservedStock({
        inventoryId,
        now,
      });

      expect(firstRun.totalDriftDetected).toBe(0);
      expect(firstRun.totalReconciled).toBe(0);
      expect(secondRun.totalDriftDetected).toBe(0);
      expect(secondRun.totalReconciled).toBe(0);
      expect(inventory.reserved).toBe(5);
    });
  });

  describe('Fase GREEN & REFACTOR: Concurrencia e Integración Transaccional', () => {
    it('debe usar bloqueo pesimista SELECT FOR UPDATE sobre el inventario para evitar carreras concurrentes con checkout/POS', async () => {
      const now = new Date('2026-10-27T12:00:00Z');
      const inventoryId = '77777777-7777-4777-8777-777777777777';

      const inventory: any = {
        id: inventoryId,
        stock: 50,
        reserved: 10,
      };

      let lockAcquired = false;

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === Inventory) {
              return {
                setLock: jest.fn().mockImplementation((mode: string) => {
                  if (mode === 'pessimistic_write') {
                    lockAcquired = true;
                  }
                  return fakeTx.createQueryBuilder(cls);
                }),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(inventory),
                getMany: jest.fn().mockResolvedValue([inventory]),
              };
            }
            if (cls === InventoryReservation) {
              return {
                select: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getRawOne: jest.fn().mockResolvedValue({ totalReserved: '7' }),
              };
            }
            return {};
          }),
          findOne: jest.fn().mockResolvedValue(inventory),
          save: jest
            .fn()
            .mockImplementation((cls: any, e: any) =>
              Promise.resolve(e || cls),
            ),
        };
        return cb(fakeTx);
      });

      await availabilityService.reconcileReservedStock({ inventoryId, now });

      expect(lockAcquired).toBe(true);
      expect(inventory.reserved).toBe(7);
    });
  });
});
