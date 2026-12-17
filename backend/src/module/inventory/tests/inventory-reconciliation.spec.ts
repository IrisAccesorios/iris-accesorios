import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { InventoryReconciliationService } from '../services/inventory-reconciliation.service';
import { InventoryMovementRepository } from '../repositories/inventory-movement.repository';
import { InventoryDetailRepository } from '../repositories/inventory-detail.repository';
import { InventoryRepository } from '../repositories/inventory.repository';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { Inventory } from '../entities/inventory.entity';
import { MovementType } from '../enums/movement-type.enum';
import { AdjustmentReason } from '../enums/adjustment-reason.enum';

describe('InventoryReconciliationService (BE-FIX-INV-12)', () => {
  let service: InventoryReconciliationService;
  let dataSource: DataSource;
  let mockEntityManager: Partial<EntityManager>;

  const mockAdminUser = {
    userId: 'admin-user-uuid',
    id: 'admin-user-uuid',
    email: 'admin@ecommerce.com',
    roles: ['ADMIN'],
    permissions: ['inventory:reconcile', 'inventory:write', 'inventory:read'],
  };

  const mockUnauthorizedUser = {
    userId: 'cashier-user-uuid',
    id: 'cashier-user-uuid',
    email: 'cashier@ecommerce.com',
    roles: ['CASHIER'],
    permissions: ['inventory:read'],
  };

  beforeEach(async () => {
    mockEntityManager = {
      findOne: jest.fn(),
      find: jest.fn(),
      save: jest.fn((entityClass, entity) =>
        Promise.resolve(entity || entityClass),
      ),
      create: jest.fn((entityClass, plain) => ({ ...plain })),
      createQueryBuilder: jest.fn(),
      transaction: jest.fn(async (cb: any) => cb(mockEntityManager)),
    };

    const mockDataSource = {
      manager: mockEntityManager,
      createEntityManager: () => mockEntityManager,
      transaction: jest.fn(async (cb: any) => cb(mockEntityManager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryReconciliationService,
        { provide: DataSource, useValue: mockDataSource },
        { provide: InventoryMovementRepository, useValue: {} },
        { provide: InventoryDetailRepository, useValue: {} },
        { provide: InventoryRepository, useValue: {} },
      ],
    }).compile();

    service = module.get<InventoryReconciliationService>(
      InventoryReconciliationService,
    );
    dataSource = module.get<DataSource>(DataSource);
  });

  describe('Fase RED: Detección y Diagnóstico en dry-run', () => {
    it('debe detectar discrepancia contable exacta entre persistedStock y la suma de movimientos sin mutar BD', async () => {
      // persistedStock = 100, pero movimientos suman 70 (discrepancia = +30)
      const mockDetail: Partial<InventoryDetail> = {
        id: 'detail-uuid-1',
        sku: 'SKU-SHIRT-M-BLUE',
        stock: 100,
        inventoryId: 'inv-uuid-1',
        branchId: 'branch-uuid-1',
      };

      const mockMovements: Partial<InventoryMovement>[] = [
        {
          id: 'mov-1',
          type: MovementType.IN,
          quantity: 50,
          inventoryDetailId: 'detail-uuid-1',
          createdAt: new Date('2026-02-01T10:00:00Z'),
          referenceType: 'PURCHASE',
          referenceId: 'po-101',
        },
        {
          id: 'mov-2',
          type: MovementType.IN,
          quantity: 30,
          inventoryDetailId: 'detail-uuid-1',
          createdAt: new Date('2026-02-02T10:00:00Z'),
          referenceType: 'PURCHASE',
          referenceId: 'po-102',
        },
        {
          id: 'mov-3',
          type: MovementType.OUT,
          quantity: 10,
          inventoryDetailId: 'detail-uuid-1',
          createdAt: new Date('2026-02-03T10:00:00Z'),
          referenceType: 'POS_SALE',
          referenceId: 'sale-201',
        },
      ];

      jest
        .spyOn(service as any, 'fetchDetailsForReconciliation')
        .mockResolvedValue([mockDetail]);
      jest
        .spyOn(service as any, 'fetchMovementsForDetail')
        .mockResolvedValue(mockMovements);
      jest
        .spyOn(service as any, 'getActiveReservationsForDetail')
        .mockResolvedValue(0);

      const report = await service.diagnoseDiscrepancies({
        branchId: 'branch-uuid-1',
        dryRun: true,
      });

      expect(report.totalEvaluated).toBe(1);
      expect(report.discrepanciesCount).toBe(1);
      expect(report.items[0]).toMatchObject({
        inventoryDetailId: 'detail-uuid-1',
        sku: 'SKU-SHIRT-M-BLUE',
        persistedStock: 100,
        ledgerCalculatedStock: 70, // 50 + 30 - 10
        discrepancy: 30,
      });
      // Verificación de que en dry-run NO se invocó save
      expect(mockEntityManager.save).not.toHaveBeenCalled();
    });

    it('debe clasificar correctamente PRE_MIGRATION vs POST_MIGRATION según la fecha de corte', async () => {
      const cutoffDate = '2026-01-01T00:00:00.000Z';

      const preDetail: Partial<InventoryDetail> = {
        id: 'detail-pre',
        sku: 'SKU-PRE',
        stock: 50,
        inventoryId: 'inv-pre',
        branchId: 'branch-uuid-1',
      };
      const postDetail: Partial<InventoryDetail> = {
        id: 'detail-post',
        sku: 'SKU-POST',
        stock: 80,
        inventoryId: 'inv-post',
        branchId: 'branch-uuid-1',
      };

      const preMovements: Partial<InventoryMovement>[] = [
        {
          id: 'mov-pre',
          type: MovementType.IN,
          quantity: 40,
          inventoryDetailId: 'detail-pre',
          createdAt: new Date('2025-12-15T00:00:00Z'),
        },
      ];

      const postMovements: Partial<InventoryMovement>[] = [
        {
          id: 'mov-post',
          type: MovementType.IN,
          quantity: 60,
          inventoryDetailId: 'detail-post',
          createdAt: new Date('2026-03-01T00:00:00Z'),
        },
      ];

      jest
        .spyOn(service as any, 'fetchDetailsForReconciliation')
        .mockResolvedValue([preDetail, postDetail]);
      jest
        .spyOn(service as any, 'fetchMovementsForDetail')
        .mockImplementation((detailId: string) => {
          if (detailId === 'detail-pre') return Promise.resolve(preMovements);
          return Promise.resolve(postMovements);
        });
      jest
        .spyOn(service as any, 'getActiveReservationsForDetail')
        .mockResolvedValue(0);

      const report = await service.diagnoseDiscrepancies({
        cutoffDate,
        dryRun: true,
      });

      expect(report.preMigrationCount).toBe(1);
      expect(report.postMigrationCount).toBe(1);
      const preItem = report.items.find(
        (i) => i.inventoryDetailId === 'detail-pre',
      );
      const postItem = report.items.find(
        (i) => i.inventoryDetailId === 'detail-post',
      );
      expect(preItem?.cutoffClassification).toBe('PRE_MIGRATION');
      expect(postItem?.cutoffClassification).toBe('POST_MIGRATION');
    });

    it('debe generar informe CSV con todas las cabeceras requeridas', () => {
      const discrepancies = [
        {
          branchId: 'branch-1',
          inventoryId: 'inv-1',
          inventoryDetailId: 'det-1',
          productVariantId: 'var-1',
          sku: 'SKU-TEST-1',
          persistedStock: 100,
          ledgerCalculatedStock: 80,
          discrepancy: 20,
          cutoffClassification: 'POST_MIGRATION' as const,
          lastMovementReference: 'SALE-123',
          lastMovementDate: new Date('2026-02-10T12:00:00Z'),
          activeReservationsCount: 5,
        },
      ];

      const csv = service.generateCsvReport(discrepancies);
      const lines = csv.trim().split('\n');

      expect(lines[0]).toContain(
        'branchId,sku,productVariantId,persistedStock,ledgerCalculatedStock,discrepancy,cutoffClassification,lastMovementReference',
      );
      expect(lines[1]).toContain(
        'branch-1,SKU-TEST-1,var-1,100,80,20,POST_MIGRATION,SALE-123',
      );
    });
  });

  describe('Fase RED: Reparación Aprobada e Inmutabilidad del Kardex', () => {
    it('debe rechazar la reparación si dryRun es false y approved es false', async () => {
      await expect(
        service.repairDiscrepancies(
          {
            dryRun: false,
            approved: false,
          },
          mockAdminUser,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar la reparación si el usuario no tiene rol administrador o permisos de auditoría', async () => {
      await expect(
        service.repairDiscrepancies(
          {
            dryRun: false,
            approved: true,
          },
          mockUnauthorizedUser,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe ejecutar reparación aprobada insertando movimiento compensatorio formal en el ledger (cero UPDATE masivo silencioso)', async () => {
      const mockDetail: Partial<InventoryDetail> = {
        id: 'detail-uuid-1',
        sku: 'SKU-ITEM-1',
        stock: 50,
        inventoryId: 'inv-uuid-1',
        branchId: 'branch-uuid-1',
      };
      const mockInventory: Partial<Inventory> = {
        id: 'inv-uuid-1',
        productId: 'prod-uuid-1',
        branchId: 'branch-uuid-1',
        stock: 50,
      };

      // Ledger suma 70, persistedStock es 50 -> discrepancia de -20.
      // Se debe ajustar a 70 (o targetStock) creando movimiento compensatorio de +20
      const mockMovements: Partial<InventoryMovement>[] = [
        {
          id: 'mov-1',
          type: MovementType.IN,
          quantity: 70,
          inventoryDetailId: 'detail-uuid-1',
          createdAt: new Date('2026-02-01T10:00:00Z'),
        },
      ];

      jest
        .spyOn(service as any, 'fetchDetailsForReconciliation')
        .mockResolvedValue([mockDetail]);
      jest
        .spyOn(service as any, 'fetchMovementsForDetail')
        .mockResolvedValue(mockMovements);
      jest
        .spyOn(service as any, 'getActiveReservationsForDetail')
        .mockResolvedValue(0);

      // Mock de bloqueo pesimista canónico y entityManager
      const mockTx: Partial<EntityManager> = {
        find: jest.fn().mockImplementation((entityClass) => {
          if (entityClass === InventoryDetail)
            return Promise.resolve([mockDetail]);
          return Promise.resolve([]);
        }),
        findOne: jest.fn().mockImplementation((entityClass, options) => {
          if (entityClass === InventoryDetail)
            return Promise.resolve(mockDetail);
          if (entityClass === Inventory) return Promise.resolve(mockInventory);
          return Promise.resolve(null);
        }),
        save: jest.fn((entityClass, entity) =>
          Promise.resolve(entity || entityClass),
        ),
        create: jest.fn((entityClass, plain) => ({ ...plain })),
        createQueryBuilder: jest.fn().mockReturnValue({
          innerJoinAndSelect: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockDetail),
          getMany: jest.fn().mockResolvedValue([mockDetail]),
          getRawOne: jest.fn().mockResolvedValue({ total: 0 }),
        }),
      };

      (dataSource.transaction as jest.Mock).mockImplementation(
        async (cb: any) => cb(mockTx),
      );

      const result = await service.repairDiscrepancies(
        {
          branchId: 'branch-uuid-1',
          dryRun: false,
          approved: true,
          details: [
            {
              inventoryDetailId: 'detail-uuid-1',
              targetStock: 70,
              notes: 'Ajuste compensatorio auditado',
            },
          ],
        },
        mockAdminUser,
      );

      expect(result.repairedCount).toBe(1);
      expect(mockTx.save).toHaveBeenCalledWith(
        InventoryDetail,
        expect.objectContaining({
          id: 'detail-uuid-1',
          stock: 70,
        }),
      );
      // Validar que se creó y persistió el movimiento compensatorio con motivo LEDGER_RECONCILIATION
      expect(mockTx.create).toHaveBeenCalledWith(
        InventoryMovement,
        expect.objectContaining({
          type: MovementType.ADJUST,
          inventoryDetailId: 'detail-uuid-1',
          stockBefore: 50,
          stockAfter: 70,
          notes: expect.stringContaining(
            AdjustmentReason.LEDGER_RECONCILIATION,
          ),
          createdById: mockAdminUser.userId,
        }),
      );
    });

    it('debe ser idempotente y no aplicar reparaciones redundantes si la variante ya está cuadrada (diff = 0)', async () => {
      const mockDetail: Partial<InventoryDetail> = {
        id: 'detail-uuid-square',
        sku: 'SKU-SQUARE',
        stock: 100,
        inventoryId: 'inv-uuid-1',
        branchId: 'branch-uuid-1',
      };

      const mockMovements: Partial<InventoryMovement>[] = [
        {
          id: 'mov-square',
          type: MovementType.IN,
          quantity: 100,
          inventoryDetailId: 'detail-uuid-square',
          createdAt: new Date('2026-02-01T10:00:00Z'),
        },
      ];

      jest
        .spyOn(service as any, 'fetchDetailsForReconciliation')
        .mockResolvedValue([mockDetail]);
      jest
        .spyOn(service as any, 'fetchMovementsForDetail')
        .mockResolvedValue(mockMovements);
      jest
        .spyOn(service as any, 'getActiveReservationsForDetail')
        .mockResolvedValue(0);

      const mockTx = {
        save: jest.fn(),
        create: jest.fn(),
        find: jest.fn().mockResolvedValue([mockDetail]),
        findOne: jest.fn().mockResolvedValue(mockDetail),
        createQueryBuilder: jest.fn().mockReturnValue({
          innerJoinAndSelect: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockDetail),
          getMany: jest.fn().mockResolvedValue([mockDetail]),
          getRawOne: jest.fn().mockResolvedValue({ total: 0 }),
        }),
      };
      (dataSource.transaction as jest.Mock).mockImplementation(
        async (cb: any) => cb(mockTx),
      );

      const result = await service.repairDiscrepancies(
        {
          branchId: 'branch-uuid-1',
          dryRun: false,
          approved: true,
          details: [{ inventoryDetailId: 'detail-uuid-square' }],
        },
        mockAdminUser,
      );

      expect(result.repairedCount).toBe(0);
      expect(result.skippedCount).toBe(1);
      expect(mockTx.save).not.toHaveBeenCalled();
    });

    it('debe proteger stock comprometido en reservas activas impidiendo que una reparación negativa deje reservas sin respaldo', async () => {
      const mockDetail: Partial<InventoryDetail> = {
        id: 'detail-uuid-res',
        sku: 'SKU-RES-PROTECTED',
        stock: 50,
        inventoryId: 'inv-uuid-1',
        branchId: 'branch-uuid-1',
      };

      const mockMovements: Partial<InventoryMovement>[] = [
        {
          id: 'mov-1',
          type: MovementType.IN,
          quantity: 20,
          inventoryDetailId: 'detail-uuid-res',
          createdAt: new Date('2026-02-01T10:00:00Z'),
        },
      ];

      jest
        .spyOn(service as any, 'fetchDetailsForReconciliation')
        .mockResolvedValue([mockDetail]);
      jest
        .spyOn(service as any, 'fetchMovementsForDetail')
        .mockResolvedValue(mockMovements);
      // Hay 35 unidades reservadas activas. Reducir a 20 dejaría 15 unidades reservadas descubiertas!
      jest
        .spyOn(service as any, 'getActiveReservationsForDetail')
        .mockResolvedValue(35);

      const mockTx = {
        save: jest.fn(),
        create: jest.fn(),
        find: jest.fn().mockResolvedValue([mockDetail]),
        findOne: jest.fn().mockResolvedValue(mockDetail),
        createQueryBuilder: jest.fn().mockReturnValue({
          innerJoinAndSelect: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockDetail),
          getMany: jest.fn().mockResolvedValue([mockDetail]),
          getRawOne: jest.fn().mockResolvedValue({ total: 35 }),
        }),
      };
      (dataSource.transaction as jest.Mock).mockImplementation(
        async (cb: any) => cb(mockTx),
      );

      await expect(
        service.repairDiscrepancies(
          {
            branchId: 'branch-uuid-1',
            dryRun: false,
            approved: true,
            details: [
              {
                inventoryDetailId: 'detail-uuid-res',
                targetStock: 20,
              },
            ],
          },
          mockAdminUser,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('debe calcular exactamente el saldo teórico sumando IN, restando OUT/CONSUME, aplicando deltas de ADJUST e ignorando lógicos', () => {
      const movements: Partial<InventoryMovement>[] = [
        { type: MovementType.IN, quantity: 100 },
        { type: MovementType.OUT, quantity: 20 },
        { type: MovementType.CONSUME, quantity: 10 },
        { type: MovementType.ADJUST, stockBefore: 70, stockAfter: 75 }, // +5
        { type: MovementType.RESERVE, quantity: 15 }, // lógico: 0
        { type: MovementType.RELEASE, quantity: 15 }, // lógico: 0
      ];

      const balance = service.calculateLedgerStock(movements);
      // 100 - 20 - 10 + 5 + 0 = 75
      expect(balance).toBe(75);
    });

    it('debe reparar automáticamente por lote completo de sucursal si details no es provisto', async () => {
      const mockDetail: Partial<InventoryDetail> = {
        id: 'detail-batch-1',
        sku: 'SKU-BATCH-1',
        stock: 30,
        inventoryId: 'inv-uuid-1',
        branchId: 'branch-uuid-1',
      };

      const mockMovements: Partial<InventoryMovement>[] = [
        {
          id: 'mov-batch',
          type: MovementType.IN,
          quantity: 45,
          inventoryDetailId: 'detail-batch-1',
        },
      ];

      jest
        .spyOn(service as any, 'fetchDetailsForReconciliation')
        .mockResolvedValue([mockDetail]);
      jest
        .spyOn(service as any, 'fetchMovementsForDetail')
        .mockResolvedValue(mockMovements);
      jest
        .spyOn(service as any, 'getActiveReservationsForDetail')
        .mockResolvedValue(0);

      const mockTx = {
        save: jest.fn().mockImplementation((cls, ent) => Promise.resolve(ent)),
        create: jest.fn().mockImplementation((cls, ent) => ({ ...ent })),
        find: jest.fn().mockResolvedValue([mockDetail]),
        findOne: jest.fn().mockResolvedValue(mockDetail),
        createQueryBuilder: jest.fn().mockReturnValue({
          innerJoinAndSelect: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockDetail),
          getMany: jest.fn().mockResolvedValue([mockDetail]),
          getRawOne: jest.fn().mockResolvedValue({ total: 0 }),
        }),
      };
      (dataSource.transaction as jest.Mock).mockImplementation(
        async (cb: any) => cb(mockTx),
      );

      const result = await service.repairDiscrepancies(
        {
          branchId: 'branch-uuid-1',
          dryRun: false,
          approved: true,
        },
        mockAdminUser,
      );

      expect(result.repairedCount).toBe(1);
      expect(mockTx.save).toHaveBeenCalledWith(
        InventoryDetail,
        expect.objectContaining({ stock: 45 }),
      );
    });
  });
});
