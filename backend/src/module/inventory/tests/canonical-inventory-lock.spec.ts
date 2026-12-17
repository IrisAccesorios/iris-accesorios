import {
  BadRequestException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  sortCanonicalLockTargets,
  acquireCanonicalInventoryLocks,
  withDeadlockRetry,
  compareCanonicalLockTargets,
  InventoryLockTarget,
} from '../helpers/canonical-inventory-lock.helper';
import { Inventory } from '../entities/inventory.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';

describe('BE-FIX-INV-10: Protocolo Unificado de Bloqueo Transaccional Canónico (TDD)', () => {
  describe('1. Ordenamiento determinista de lotes desordenados (Canonical Sorting)', () => {
    it('debe ordenar determinísticamente por branchId -> inventoryId ASC -> variant/detailId ASC', () => {
      const unordered: InventoryLockTarget[] = [
        {
          branchId: 'branch-2',
          inventoryId: 'inv-b',
          inventoryDetailId: 'detail-2',
        },
        {
          branchId: 'branch-1',
          inventoryId: 'inv-z',
          inventoryDetailId: 'detail-9',
        },
        {
          branchId: 'branch-1',
          inventoryId: 'inv-a',
          inventoryDetailId: 'detail-1',
        },
        {
          branchId: 'branch-1',
          inventoryId: 'inv-a',
          inventoryDetailId: 'detail-0',
        },
      ];

      const sorted = sortCanonicalLockTargets(unordered);

      expect(sorted).toEqual([
        {
          branchId: 'branch-1',
          inventoryId: 'inv-a',
          inventoryDetailId: 'detail-0',
        },
        {
          branchId: 'branch-1',
          inventoryId: 'inv-a',
          inventoryDetailId: 'detail-1',
        },
        {
          branchId: 'branch-1',
          inventoryId: 'inv-z',
          inventoryDetailId: 'detail-9',
        },
        {
          branchId: 'branch-2',
          inventoryId: 'inv-b',
          inventoryDetailId: 'detail-2',
        },
      ]);
    });

    it('debe garantizar secuencia canónica idéntica para carritos en orden inverso ([A, B] vs [B, A])', () => {
      const itemA: InventoryLockTarget = {
        branchId: 'main-branch',
        inventoryId: 'inv-100',
        inventoryDetailId: 'det-alpha',
      };
      const itemB: InventoryLockTarget = {
        branchId: 'main-branch',
        inventoryId: 'inv-200',
        inventoryDetailId: 'det-beta',
      };

      const ecommerceCart = [itemA, itemB];
      const posCart = [itemB, itemA];

      const sortedEcommerce = sortCanonicalLockTargets(ecommerceCart);
      const sortedPos = sortCanonicalLockTargets(posCart);

      expect(sortedEcommerce).toEqual(sortedPos);
      expect(sortedEcommerce[0].inventoryId).toBe('inv-100');
      expect(sortedEcommerce[1].inventoryId).toBe('inv-200');
    });

    it('debe manejar branchId nulo o undefined de manera uniforme y determinista', () => {
      const items: InventoryLockTarget[] = [
        {
          branchId: 'branch-b',
          inventoryId: 'inv-1',
          inventoryDetailId: 'det-1',
        },
        { branchId: null, inventoryId: 'inv-1', inventoryDetailId: 'det-2' },
        {
          branchId: undefined,
          inventoryId: 'inv-0',
          inventoryDetailId: 'det-0',
        },
      ];

      const sorted = sortCanonicalLockTargets(items);

      expect(sorted[0].branchId == null).toBe(true);
      expect(sorted[0].inventoryId).toBe('inv-0');
      expect(sorted[1].branchId == null).toBe(true);
      expect(sorted[1].inventoryId).toBe('inv-1');
      expect(sorted[2].branchId).toBe('branch-b');
    });
  });

  describe('2. Adquisición de bloqueos canónicos (acquireCanonicalInventoryLocks)', () => {
    let mockManager: any;
    let lockSequence: string[];

    beforeEach(() => {
      lockSequence = [];

      mockManager = {
        query: jest.fn().mockResolvedValue([]),
        findOne: jest.fn(),
        createQueryBuilder: jest.fn((entity, alias) => {
          const qb: any = {
            _entity: entity,
            _alias: alias,
            _whereClause: '',
            _whereParams: {},
            setLock: jest.fn(function (mode) {
              return this;
            }),
            where: jest.fn(function (clause, params) {
              qb._whereClause = clause;
              qb._whereParams = params;
              return this;
            }),
            andWhere: jest.fn(function () {
              return this;
            }),
            getOne: jest.fn(async () => {
              const entityName =
                entity === Inventory ? 'Inventory' : 'InventoryDetail';
              const id =
                qb._whereParams?.id ||
                qb._whereParams?.inventoryId ||
                qb._whereParams?.detailId;
              lockSequence.push(`${entityName}:${id}`);

              if (entity === Inventory) {
                const inv = new Inventory();
                inv.id = id;
                inv.stock = 50;
                inv.reserved = 10;
                return inv;
              }
              if (entity === InventoryDetail) {
                const det = new InventoryDetail();
                det.id = id;
                det.stock = 25;
                det.inventoryId = 'inv-1';
                return det;
              }
              return null;
            }),
          };
          return qb;
        }),
      };
    });

    it('debe configurar timeouts y adquirir bloqueos en orden Inventory (ASC) y luego InventoryDetail (ASC)', async () => {
      const targets: InventoryLockTarget[] = [
        {
          branchId: 'branch-1',
          inventoryId: 'inv-2',
          inventoryDetailId: 'det-2',
        },
        {
          branchId: 'branch-1',
          inventoryId: 'inv-1',
          inventoryDetailId: 'det-1',
        },
      ];

      const result = await acquireCanonicalInventoryLocks(mockManager, targets);

      // Timeout configurado
      expect(mockManager.query).toHaveBeenCalledWith(
        expect.stringContaining("lock_timeout = '3000ms'"),
      );
      expect(mockManager.query).toHaveBeenCalledWith(
        expect.stringContaining("statement_timeout = '10000ms'"),
      );

      // Verificación de orden estricto canónico:
      // Primero Inventories en orden ASC (inv-1, luego inv-2)
      // Luego Details en orden ASC (det-1, luego det-2)
      expect(lockSequence).toEqual([
        'Inventory:inv-1',
        'Inventory:inv-2',
        'InventoryDetail:det-1',
        'InventoryDetail:det-2',
      ]);

      expect(result.inventories.has('inv-1')).toBe(true);
      expect(result.inventories.has('inv-2')).toBe(true);
      expect(result.details.has('det-1')).toBe(true);
      expect(result.details.has('det-2')).toBe(true);
    });

    it('debe rechazar con BadRequestException si la lista de targets está vacía', async () => {
      await expect(
        acquireCanonicalInventoryLocks(mockManager, []),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con NotFoundException si un Inventory requerido no existe', async () => {
      mockManager.createQueryBuilder = jest.fn(() => ({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      }));

      await expect(
        acquireCanonicalInventoryLocks(mockManager, [
          { inventoryId: 'non-existent-inv', inventoryDetailId: 'det-1' },
        ]),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('3. Reintento controlado ante 40P01 / 40001 (withDeadlockRetry)', () => {
    it('debe reintentar y resolver exitosamente si se produce un error transitorio 40P01 (deadlock)', async () => {
      let attempts = 0;
      const op = jest.fn(async () => {
        attempts++;
        if (attempts < 3) {
          const err: any = new Error('deadlock detected');
          err.code = '40P01';
          throw err;
        }
        return 'SUCCESS_AFTER_RETRY';
      });

      const result = await withDeadlockRetry(op, {
        maxRetries: 3,
        initialDelayMs: 5,
        maxDelayMs: 20,
      });

      expect(result).toBe('SUCCESS_AFTER_RETRY');
      expect(attempts).toBe(3);
    });

    it('debe reintentar ante error 40001 (serialization failure)', async () => {
      let attempts = 0;
      const op = jest.fn(async () => {
        attempts++;
        if (attempts === 1) {
          const err: any = new Error('could not serialize access');
          err.code = '40001';
          throw err;
        }
        return 'SERIALIZATION_OK';
      });

      const result = await withDeadlockRetry(op, {
        maxRetries: 2,
        initialDelayMs: 5,
      });

      expect(result).toBe('SERIALIZATION_OK');
      expect(attempts).toBe(2);
    });

    it('debe propagar el error si supera el límite de reintentos', async () => {
      const op = jest.fn(async () => {
        const err: any = new Error('deadlock detected');
        err.code = '40P01';
        throw err;
      });

      await expect(
        withDeadlockRetry(op, {
          maxRetries: 2,
          initialDelayMs: 2,
          maxDelayMs: 5,
        }),
      ).rejects.toThrow('deadlock detected');
      expect(op).toHaveBeenCalledTimes(3); // intento 0, 1, 2 = 3 intentos
    });

    it('NO debe reintentar si el error es de negocio o validación (400, 404, 409)', async () => {
      const op = jest.fn(async () => {
        throw new NotFoundException('Recurso no encontrado');
      });

      await expect(
        withDeadlockRetry(op, {
          maxRetries: 3,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(op).toHaveBeenCalledTimes(1);
    });
  });
});
