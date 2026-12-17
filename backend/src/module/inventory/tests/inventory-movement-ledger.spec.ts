import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import {
  MovementType,
  isPhysicalMovement,
  isLogicalMovement,
} from '../enums/movement-type.enum';
import { MovementReferenceType } from '../enums/movement-reference-type.enum';
import { InventoryMovementRepository } from '../repositories/inventory-movement.repository';
import { ImmutableLedgerException } from '../exceptions/immutable-ledger.exception';
import { MovementChannel } from '../enums/movement-channel.enum';

describe('BE-FIX-INV-09: Bitácora inmutable (Ledger) de movimientos de inventario', () => {
  let repository: InventoryMovementRepository;
  let mockDataSource: any;

  beforeEach(async () => {
    mockDataSource = {
      createEntityManager: jest.fn().mockReturnValue({}),
      transaction: jest.fn(),
      manager: {
        transaction: jest.fn(),
        findOne: jest.fn(),
        save: jest.fn(),
        create: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryMovementRepository,
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    repository = module.get<InventoryMovementRepository>(
      InventoryMovementRepository,
    );
  });

  describe('Fase RED: Pruebas unitarias del ledger inmutable', () => {
    it('debe registrar exitosamente un movimiento con saldos beforeQuantity y afterQuantity deterministas', async () => {
      const detail: any = {
        id: 'detail-uuid-1',
        inventoryId: 'inv-uuid-1',
        stock: 10,
      };

      const dto = {
        type: MovementType.IN,
        quantity: 5,
        referenceType: MovementReferenceType.PURCHASE,
        referenceId: 'purchase-uuid-1',
        productVariantId: 'var-uuid-1',
        inventoryDetailId: detail.id,
        channel: MovementChannel.TIENDA_FISICA,
        idempotencyKey: 'idemp-key-1',
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          findOne: jest.fn().mockImplementation((cls: any, opts: any) => {
            if (cls === InventoryMovement) return Promise.resolve(null);
            if (cls === InventoryDetail) return Promise.resolve(detail);
            return Promise.resolve(null);
          }),
          createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
            if (cls === InventoryDetail) {
              return {
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(detail),
              };
            }
            return {
              where: jest.fn().mockReturnThis(),
              andWhere: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }),
          create: jest.fn().mockImplementation((cls: any, data: any) => ({
            id: 'mov-uuid-1',
            ...data,
          })),
          save: jest
            .fn()
            .mockImplementation((cls: any, entity: any) =>
              Promise.resolve(entity || cls),
            ),
        };
        return cb(fakeTx);
      });

      const movement = await repository.recordMovement(dto);

      expect(movement).toBeDefined();
      expect(movement.type).toBe(MovementType.IN);
      expect(movement.quantity).toBe(5);
      expect(movement.beforeQuantity).toBe(10);
      expect(movement.afterQuantity).toBe(15);
      expect(movement.idempotencyKey).toBe('idemp-key-1');
      expect(movement.referenceType).toBe(MovementReferenceType.PURCHASE);
      expect(movement.referenceId).toBe('purchase-uuid-1');
    });

    it('debe decrementar stock físico en movimientos OUT o CONSUME (beforeQuantity -> afterQuantity)', async () => {
      const detail: any = {
        id: 'detail-uuid-out',
        inventoryId: 'inv-uuid-1',
        stock: 20,
      };

      const dto = {
        type: MovementType.OUT,
        quantity: 4,
        referenceType: MovementReferenceType.ORDER,
        referenceId: 'ord-out-1',
        productVariantId: 'var-out-1',
        inventoryDetailId: detail.id,
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          findOne: jest.fn().mockResolvedValue(null),
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(detail),
          }),
          create: jest.fn().mockImplementation((cls: any, data: any) => ({
            id: 'mov-out-1',
            ...data,
          })),
          save: jest
            .fn()
            .mockImplementation((cls: any, entity: any) =>
              Promise.resolve(entity || cls),
            ),
        };
        return cb(fakeTx);
      });

      const movement = await repository.recordMovement(dto);

      expect(movement.type).toBe(MovementType.OUT);
      expect(movement.beforeQuantity).toBe(20);
      expect(movement.afterQuantity).toBe(16);
      expect(detail.stock).toBe(16);
    });

    it('no debe alterar stock físico en movimientos puramente lógicos como RESERVE o RELEASE', async () => {
      const detail: any = {
        id: 'detail-uuid-reserve',
        inventoryId: 'inv-uuid-1',
        stock: 20,
      };

      const dto = {
        type: MovementType.RESERVE,
        quantity: 5,
        referenceType: MovementReferenceType.ORDER,
        referenceId: 'ord-reserve-1',
        productVariantId: 'var-reserve-1',
        inventoryDetailId: detail.id,
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          findOne: jest.fn().mockResolvedValue(null),
          createQueryBuilder: jest.fn().mockReturnValue({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(detail),
          }),
          create: jest.fn().mockImplementation((cls: any, data: any) => ({
            id: 'mov-reserve-1',
            ...data,
          })),
          save: jest
            .fn()
            .mockImplementation((cls: any, entity: any) =>
              Promise.resolve(entity || cls),
            ),
        };
        return cb(fakeTx);
      });

      const movement = await repository.recordMovement(dto);

      expect(movement.type).toBe(MovementType.RESERVE);
      expect(movement.beforeQuantity).toBe(20);
      expect(movement.afterQuantity).toBe(20);
      expect(detail.stock).toBe(20); // Intacto
    });

    it('debe rechazar con 409 ConflictException si se intenta registrar un movimiento con idempotencyKey ya existente', async () => {
      const existingMovement = {
        id: 'mov-existing-1',
        idempotencyKey: 'duplicate-key',
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          findOne: jest.fn().mockImplementation((cls: any, opts: any) => {
            if (cls === InventoryMovement)
              return Promise.resolve(existingMovement);
            return Promise.resolve(null);
          }),
        };
        return cb(fakeTx);
      });

      await expect(
        repository.recordMovement({
          type: MovementType.OUT,
          quantity: 2,
          referenceType: MovementReferenceType.ORDER,
          referenceId: 'ord-1',
          productVariantId: 'var-1',
          inventoryDetailId: 'detail-1',
          idempotencyKey: 'duplicate-key',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('debe rechazar con 409 ConflictException si ya existe un movimiento para el mismo evento de negocio compuesto', async () => {
      const existingMovement = {
        id: 'mov-duplicate-event',
        referenceType: MovementReferenceType.ORDER,
        referenceId: 'ord-100',
        productVariantId: 'var-100',
        type: MovementType.OUT,
      };

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          findOne: jest.fn().mockImplementation((cls: any, opts: any) => {
            if (cls === InventoryMovement) {
              if (opts?.where?.referenceId === 'ord-100') {
                return Promise.resolve(existingMovement);
              }
            }
            return Promise.resolve(null);
          }),
        };
        return cb(fakeTx);
      });

      await expect(
        repository.recordMovement({
          type: MovementType.OUT,
          quantity: 1,
          referenceType: MovementReferenceType.ORDER,
          referenceId: 'ord-100',
          productVariantId: 'var-100',
          inventoryDetailId: 'detail-100',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('debe bloquear cualquier intento de mutación o borrado lanzando ImmutableLedgerException (append-only)', async () => {
      await expect(
        repository.update('any-id', { quantity: 99 }),
      ).rejects.toThrow(ImmutableLedgerException);

      await expect(repository.delete('any-id')).rejects.toThrow(
        ImmutableLedgerException,
      );

      await expect(repository.remove({} as any)).rejects.toThrow(
        ImmutableLedgerException,
      );

      await expect(repository.softDelete('any-id')).rejects.toThrow(
        ImmutableLedgerException,
      );

      await expect(repository.softRemove({} as any)).rejects.toThrow(
        ImmutableLedgerException,
      );
    });

    it('debe rechazar entradas inválidas con 400 BadRequestException (cantidad no positiva o tipo inválido)', async () => {
      await expect(
        repository.recordMovement({
          type: MovementType.IN,
          quantity: 0, // Invalido
          referenceType: MovementReferenceType.MANUAL_ADJUST,
          referenceId: 'adj-1',
          inventoryDetailId: 'detail-1',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        repository.recordMovement({
          type: 'TIPO_INVALIDO' as any,
          quantity: 5,
          referenceType: MovementReferenceType.MANUAL_ADJUST,
          referenceId: 'adj-1',
          inventoryDetailId: 'detail-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe clasificar correctamente movimientos físicos vs lógicos según el catálogo tipado', () => {
      expect(isPhysicalMovement(MovementType.IN)).toBe(true);
      expect(isPhysicalMovement(MovementType.OUT)).toBe(true);
      expect(isPhysicalMovement(MovementType.ADJUST)).toBe(true);
      expect(isPhysicalMovement(MovementType.CONSUME)).toBe(true);

      expect(isPhysicalMovement(MovementType.RESERVE)).toBe(false);
      expect(isPhysicalMovement(MovementType.RELEASE)).toBe(false);

      expect(isLogicalMovement(MovementType.RESERVE)).toBe(true);
      expect(isLogicalMovement(MovementType.RELEASE)).toBe(true);
      expect(isLogicalMovement(MovementType.IN)).toBe(false);
    });
  });

  describe('Fase GREEN & REFACTOR: Consultas filtradas e integridad del historial', () => {
    it('debe permitir consultar el ledger aplicando filtros por referenceType, referenceId, productVariantId y fechas', async () => {
      const mockMovements = [
        {
          id: 'mov-1',
          type: MovementType.OUT,
          quantity: 2,
          stockBefore: 10,
          stockAfter: 8,
          referenceType: MovementReferenceType.ORDER,
          referenceId: 'ord-filter-1',
          productVariantId: 'var-filter-1',
          createdAt: new Date('2026-10-27T10:00:00Z'),
        },
      ];

      const fakeQb: any = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([mockMovements, 1]),
      };

      jest.spyOn(repository, 'createQueryBuilder').mockReturnValue(fakeQb);

      const result = await repository.findLedgerPaginated({
        referenceType: 'ORDER',
        referenceId: 'ord-filter-1',
        productVariantId: 'var-filter-1',
        startDate: '2026-10-27T00:00:00Z',
        endDate: '2026-10-27T23:59:59Z',
        movementType: MovementType.OUT,
        page: 1,
        limit: 10,
      });

      expect(result.data.length).toBe(1);
      expect(result.meta.total).toBe(1);
      expect(result.data[0].referenceType).toBe('ORDER');
      expect(result.data[0].referenceId).toBe('ord-filter-1');
      expect(fakeQb.andWhere).toHaveBeenCalledWith(
        'm.referenceType = :referenceType',
        { referenceType: 'ORDER' },
      );
    });
  });
});
