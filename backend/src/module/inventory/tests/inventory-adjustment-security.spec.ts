/**
 * BE-FIX-INV-11: Suite de Pruebas Unitarias de Seguridad y Aislamiento de Ajustes Manuales
 *
 * Cubre:
 * 1. Aislamiento multi-sucursal inquebrantable (403 si operador intenta ajustar otra sucursal).
 * 2. Protección de existencias comprometidas en reservas activas contra ajustes negativos (409).
 * 3. Validación obligatoria de motivos catalogados y notas explicativas (400).
 * 4. Control y aprobación por umbral configurable (PENDING_APPROVAL si supera límite de operador).
 * 5. Idempotencia y registro inmutable en ledger de movimientos (MovementType.ADJUST).
 */

import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { InventoryService } from '../inventory.service';
import { Inventory } from '../entities/inventory.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { Product } from '../../products/entities/product.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { InventoryRepository } from '../repositories/inventory.repository';
import { InventoryDetailRepository } from '../repositories/inventory-detail.repository';
import { AdjustInventoryDto } from '../dto/adjust-inventory.dto';
import { AdjustmentReason } from '../enums/adjustment-reason.enum';
import { MovementType } from '../enums/movement-type.enum';
import { ReservationStatus } from '../enums/reservation-status.enum';

describe('BE-FIX-INV-11: Seguridad y Auditoría de Ajustes Manuales de Inventario (TDD)', () => {
  let service: InventoryService;

  const mockBranchUser = {
    userId: 'user-op-1',
    id: 'user-op-1',
    email: 'operador@sucursal1.com',
    branchId: 'branch-sucursal-1',
    roles: ['OPERATOR'],
    permissions: ['inventory:adjust', 'inventory:read'],
  };

  const mockAdminUser = {
    userId: 'user-admin-99',
    id: 'user-admin-99',
    email: 'admin@empresa.com',
    branchId: 'branch-headquarters',
    roles: ['ADMIN'],
    permissions: ['*'],
  };

  const mockSupervisorUser = {
    userId: 'user-sup-5',
    id: 'user-sup-5',
    email: 'supervisor@sucursal1.com',
    branchId: 'branch-sucursal-1',
    roles: ['SUPERVISOR'],
    permissions: ['inventory:adjust', 'inventory:adjust:supervisor'],
  };

  let mockDetail: InventoryDetail;
  let mockInventory: Inventory;
  let mockReservations: InventoryReservation[];
  let savedMovements: any[];

  let mockManager: any;
  let mockDataSource: any;

  beforeEach(async () => {
    savedMovements = [];

    mockInventory = new Inventory();
    mockInventory.id = 'inv-uuid-1';
    mockInventory.stock = 20;
    mockInventory.reserved = 5;

    mockDetail = new InventoryDetail();
    mockDetail.id = 'detail-uuid-1';
    mockDetail.inventoryId = 'inv-uuid-1';
    mockDetail.branchId = 'branch-sucursal-1';
    mockDetail.sku = 'SKU-SHIRT-M-BLUE';
    mockDetail.stock = 20;
    mockDetail.inventory = mockInventory;

    mockReservations = [
      {
        id: 'res-1',
        inventoryId: 'inv-uuid-1',
        inventoryDetailId: 'detail-uuid-1',
        quantity: 5,
        status: ReservationStatus.ACTIVE,
        expiresAt: new Date(Date.now() + 60000),
      } as any,
    ];

    mockManager = {
      query: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockImplementation((entity, opts) => {
        if (entity === InventoryDetail || entity?.name === 'InventoryDetail') {
          if (opts?.where?.id === 'detail-uuid-1')
            return Promise.resolve(mockDetail);
          return Promise.resolve(null);
        }
        if (entity === Inventory || entity?.name === 'Inventory') {
          if (opts?.where?.id === 'inv-uuid-1')
            return Promise.resolve(mockInventory);
          return Promise.resolve(null);
        }
        if (
          entity === ProductVariantConfig ||
          entity?.name === 'ProductVariantConfig'
        ) {
          if (opts?.where?.id === 'variant-uuid-1') {
            return Promise.resolve({
              id: 'variant-uuid-1',
              inventoryDetailId: 'detail-uuid-1',
              inventoryDetail: mockDetail,
            });
          }
          return Promise.resolve(null);
        }
        if (
          entity === InventoryMovement ||
          entity?.name === 'InventoryMovement'
        ) {
          const existing = savedMovements.find(
            (m) =>
              opts?.where?.idempotencyKey &&
              m.idempotencyKey === opts.where.idempotencyKey,
          );
          return Promise.resolve(existing || null);
        }
        return Promise.resolve(null);
      }),
      find: jest.fn().mockImplementation((entity, opts) => {
        if (entity === InventoryDetail || entity?.name === 'InventoryDetail') {
          return Promise.resolve([mockDetail]);
        }
        if (
          entity === InventoryReservation ||
          entity?.name === 'InventoryReservation'
        ) {
          return Promise.resolve(mockReservations);
        }
        return Promise.resolve([]);
      }),
      create: jest.fn().mockImplementation((entity, data) => ({
        id: 'mov-gen-uuid',
        ...data,
      })),
      save: jest.fn().mockImplementation((entity, data) => {
        if (
          data?.type === MovementType.ADJUST ||
          entity === InventoryMovement
        ) {
          savedMovements.push(data);
        }
        return Promise.resolve(data);
      }),
      createQueryBuilder: jest.fn((entity, alias) => {
        const qb: any = {
          _params: {} as any,
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn(function (clause, params) {
            qb._params = { ...qb._params, ...params };
            return this;
          }),
          andWhere: jest.fn(function (clause, params) {
            qb._params = { ...qb._params, ...params };
            return this;
          }),
          select: jest.fn().mockReturnThis(),
          getOne: jest.fn(async () => {
            const paramId =
              qb._params?.id || qb._params?.detailId || qb._params?.inventoryId;
            if (entity === Inventory || entity?.name === 'Inventory') {
              if (paramId && paramId !== 'inv-uuid-1') return null;
              return mockInventory;
            }
            if (
              entity === InventoryDetail ||
              entity?.name === 'InventoryDetail'
            ) {
              if (paramId && paramId !== 'detail-uuid-1') return null;
              return mockDetail;
            }
            return null;
          }),
          getRawOne: jest.fn(async () => {
            // Total active reservations sum = 5
            return { totalReserved: '5' };
          }),
        };
        return qb;
      }),
    };

    mockDataSource = {
      manager: mockManager,
      transaction: jest.fn(async (cb) => cb(mockManager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryService,
        { provide: getRepositoryToken(Inventory), useValue: {} },
        { provide: getRepositoryToken(InventoryDetail), useValue: {} },
        { provide: getRepositoryToken(InventoryMovement), useValue: {} },
        { provide: getRepositoryToken(InventoryReservation), useValue: {} },
        { provide: getRepositoryToken(Product), useValue: {} },
        { provide: InventoryRepository, useValue: {} },
        { provide: InventoryDetailRepository, useValue: {} },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get<InventoryService>(InventoryService);
  });

  describe('1. Aislamiento Multi-Sucursal (Tenant Isolation)', () => {
    it('debe rechazar con ForbiddenException (403) si el operador intenta ajustar una sucursal ajena', async () => {
      // Detalle pertenece a branch-sucursal-1, pero el operador pertenece a branch-sucursal-2
      const foreignUser = {
        ...mockBranchUser,
        branchId: 'branch-sucursal-2',
      };

      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: 5,
        reason: AdjustmentReason.FOUND,
        notes: 'Ajuste de 5 unidades encontradas en pasillo',
      };

      await expect(service.adjustInventory(dto, foreignUser)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('debe permitir a un ADMIN global ajustar existencias en cualquier sucursal', async () => {
      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: 5,
        reason: AdjustmentReason.COUNT_CORRECTION,
        notes: 'Auditoría nacional de inventario anual',
      };

      const result = await service.adjustInventory(dto, mockAdminUser);
      expect(result).toBeDefined();
      expect(result.status).toBe('APPLIED');
      expect(mockDetail.stock).toBe(25);
    });
  });

  describe('2. Protección Estricta de Reservas Activas (Zero Compromise)', () => {
    it('debe permitir ajuste negativo si el stock resultante no invade reservas activas (Stock: 20, Reservas: 5, Ajuste: -10 => 10 >= 5)', async () => {
      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: -10,
        reason: AdjustmentReason.DAMAGED,
        notes: 'Mercadería rota por caída de pallet en almacén',
      };

      const result = await service.adjustInventory(dto, mockBranchUser);

      expect(result.status).toBe('APPLIED');
      expect(mockDetail.stock).toBe(10); // 20 - 10 = 10 (cubre las 5 reservas)
    });

    it('debe rechazar con ConflictException (409) si el ajuste negativo invade reservas activas (Stock: 20, Reservas: 5, Ajuste: -18 => 2 < 5)', async () => {
      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: -18, // 20 - 18 = 2 < 5 unidades reservadas
        reason: AdjustmentReason.SHRINKAGE,
        notes: 'Merma no identificada en recuento parcial',
      };

      await expect(
        service.adjustInventory(dto, mockBranchUser),
      ).rejects.toThrow(ConflictException);
    });

    it('debe permitir ajuste negativo que invade reservas si el usuario posee permiso administrativo explícito de anulación', async () => {
      const adminWithOverride = {
        ...mockAdminUser,
        permissions: ['inventory:override-reservations'],
      };

      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: -18,
        reason: AdjustmentReason.DAMAGED,
        notes: 'Destrucción total autorizada por siniestro mayor en sucursal',
      };

      const result = await service.adjustInventory(dto, adminWithOverride);
      expect(result.status).toBe('APPLIED');
      expect(mockDetail.stock).toBe(2);
    });
  });

  describe('3. Validación de Motivos Catalogados y Justificación', () => {
    it('debe rechazar con BadRequestException si la justificación es menor a 5 caracteres', async () => {
      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: 2,
        reason: AdjustmentReason.FOUND,
        notes: 'ok', // Demasiado corta
      };

      await expect(
        service.adjustInventory(dto, mockBranchUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con BadRequestException si se omite el motivo del catálogo', async () => {
      const dto: any = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: 2,
        notes: 'Ajuste de inventario sin motivo catalogado',
      };

      await expect(
        service.adjustInventory(dto, mockBranchUser),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('4. Regla de Umbral de Aprobación (Approval Threshold)', () => {
    it('debe marcar PENDING_APPROVAL sin alterar stock físico si la cantidad supera el umbral estándar (umbral = 50) y no es supervisor', async () => {
      mockDetail.stock = 100;
      const initialStock = mockDetail.stock;

      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: 60, // > umbral 50
        reason: AdjustmentReason.FOUND,
        notes: 'Lote de 60 unidades encontradas en almacén secundario',
      };

      const result = await service.adjustInventory(dto, mockBranchUser);

      expect(result.status).toBe('PENDING_APPROVAL');
      expect(result.requiresApproval).toBe(true);
      // El stock físico NO debe haber mutado aún
      expect(mockDetail.stock).toBe(initialStock);
    });

    it('debe aplicar inmediatamente si supera el umbral pero el usuario es SUPERVISOR o ADMIN', async () => {
      mockDetail.stock = 100;
      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: 60,
        reason: AdjustmentReason.FOUND,
        notes: 'Ajuste autorizado por jefatura de tienda',
      };

      const result = await service.adjustInventory(dto, mockSupervisorUser);

      expect(result.status).toBe('APPLIED');
      expect(mockDetail.stock).toBe(160);
    });
  });

  describe('5. Idempotencia y Trazabilidad Inmutable en Ledger', () => {
    it('debe registrar el movimiento con tipo ADJUST y retornar el registro previo sin duplicar ante la misma idempotencyKey', async () => {
      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-uuid-1',
        quantity: 4,
        reason: AdjustmentReason.COUNT_CORRECTION,
        notes: 'Ajuste de conteo físico periódico',
        idempotencyKey: 'idemp-key-test-999',
      };

      // Primera ejecución
      const firstResult = await service.adjustInventory(dto, mockBranchUser);
      expect(firstResult.status).toBe('APPLIED');
      expect(mockDetail.stock).toBe(24);
      expect(firstResult.movement.type).toBe(MovementType.ADJUST);
      expect(firstResult.movement.idempotencyKey).toBe('idemp-key-test-999');

      // Segunda ejecución con la misma idempotencyKey
      const secondResult = await service.adjustInventory(dto, mockBranchUser);
      expect(secondResult.status).toBe('APPLIED');
      // No debió mutar a 28, debe mantenerse en 24
      expect(mockDetail.stock).toBe(24);
      expect(secondResult.movement.idempotencyKey).toBe('idemp-key-test-999');
    });

    it('debe rechazar con NotFoundException si la variante no existe en el catálogo', async () => {
      const dto: AdjustInventoryDto = {
        inventoryDetailId: 'detail-non-existent',
        quantity: 2,
        reason: AdjustmentReason.FOUND,
        notes: 'Ajuste de variante que no existe en BD',
      };

      await expect(
        service.adjustInventory(dto, mockBranchUser),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
