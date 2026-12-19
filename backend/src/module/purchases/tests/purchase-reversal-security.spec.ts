import { Test, TestingModule } from '@nestjs/testing';
import { NeonStorageService } from '../../storage/neon-storage.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PurchasesService } from '../purchases.service';
import { SupplierPurchase } from '../entities/supplier-purchase.entity';
import { SupplierPurchaseItem } from '../entities/supplier-purchase-item.entity';
import { PurchaseStatus } from '../enums/purchase-status.enum';
import { PurchaseReversalConflictException } from '../exceptions/purchase-reversal-conflict.exception';

describe('PurchasesService - Reversión de Compras (BE-FIX-INV-13)', () => {
  let service: PurchasesService;
  let mockQR: any;
  let mockPurchaseRepo: any;

  beforeEach(async () => {
    mockQR = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager: {
        save: jest.fn((cls, ent) => Promise.resolve(ent)),
        softDelete: jest.fn().mockResolvedValue({ affected: 1 }),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        query: jest.fn(),
      },
      query: jest.fn(),
    };

    const mockDataSource = {
      createQueryRunner: jest.fn(() => mockQR),
      transaction: jest.fn(async (cb: any) => cb(mockQR.manager)),
      query: jest.fn(),
    };

    mockPurchaseRepo = {
      findOne: jest.fn(),
      save: jest.fn((ent) => Promise.resolve(ent)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PurchasesService,
        { provide: NeonStorageService, useValue: { upload: jest.fn() } },
        {
          provide: getRepositoryToken(SupplierPurchase),
          useValue: mockPurchaseRepo,
        },
        {
          provide: getRepositoryToken(SupplierPurchaseItem),
          useValue: {},
        },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get<PurchasesService>(PurchasesService);
  });

  describe('Fase RED: Protección contra Stock Negativo y Reservas Comprometidas', () => {
    it('debe revertir exitosamente una compra intacta sin reservas activas', async () => {
      const mockPurchase: Partial<SupplierPurchase> = {
        id: 'purchase-intact',
        reference: 'CP-0001',
        status: PurchaseStatus.COMPLETED,
        deletedAt: null,
        inventoryId: 'inv-1',
        items: [
          {
            id: 'item-1',
            purchaseId: 'purchase-intact',
            sku: 'SKU-SHIRT-M-BLACK',
            quantity: 10,
            inventoryDetailId: 'detail-1',
            unitCost: 20,
            subtotal: 200,
            size: 'M',
            color: '#000000',
            createdAt: new Date(),
            purchase: null as any,
          },
        ],
      };

      mockPurchaseRepo.findOne.mockResolvedValue(mockPurchase);

      // Stock físico = 10, Reservas activas = 0. Disponible = 10 >= 10
      mockQR.query.mockImplementation(async (sql: string, params: any[]) => {
        if (sql.includes('FROM inventory_details')) {
          return [
            {
              id: 'detail-1',
              stock: 10,
              branch_id: 'branch-1',
              inventory_id: 'inv-1',
              sku: 'SKU-SHIRT-M-BLACK',
            },
          ];
        }
        if (sql.includes('FROM inventory_reservations')) {
          return [{ total_reserved: '0' }];
        }
        if (sql.includes('UPDATE inventory_details')) {
          return [];
        }
        if (sql.includes('INSERT INTO inventory_movements')) {
          return [];
        }
        return [];
      });

      await expect(
        service.softDelete('purchase-intact', 'user-1'),
      ).resolves.not.toThrow();
      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });

    it('debe rechazar la reversión con PurchaseReversalConflictException si las unidades ya fueron vendidas (stock físico insuficiente)', async () => {
      const mockPurchase: Partial<SupplierPurchase> = {
        id: 'purchase-sold',
        reference: 'CP-0002',
        status: PurchaseStatus.COMPLETED,
        deletedAt: null,
        inventoryId: 'inv-1',
        items: [
          {
            id: 'item-1',
            purchaseId: 'purchase-sold',
            sku: 'SKU-SHIRT-L-WHITE',
            quantity: 20, // Se compraron 20
            inventoryDetailId: 'detail-sold',
            unitCost: 15,
            subtotal: 300,
            size: 'L',
            color: '#FFFFFF',
            createdAt: new Date(),
            purchase: null as any,
          },
        ],
      };

      mockPurchaseRepo.findOne.mockResolvedValue(mockPurchase);

      // Se vendieron 15 en POS/web, solo quedan 5 en físico.
      mockQR.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM inventory_details')) {
          return [
            {
              id: 'detail-sold',
              stock: 5,
              branch_id: 'branch-1',
              inventory_id: 'inv-1',
              sku: 'SKU-SHIRT-L-WHITE',
            },
          ];
        }
        if (sql.includes('FROM inventory_reservations')) {
          return [{ total_reserved: '0' }];
        }
        return [];
      });

      await expect(
        service.softDelete('purchase-sold', 'user-1'),
      ).rejects.toThrow(PurchaseReversalConflictException);

      try {
        await service.softDelete('purchase-sold', 'user-1');
      } catch (err: any) {
        expect(err).toBeInstanceOf(PurchaseReversalConflictException);
        expect(err.conflictDetails).toMatchObject({
          sku: 'SKU-SHIRT-L-WHITE',
          inventoryDetailId: 'detail-sold',
          reversalQuantity: 20,
          physicalStock: 5,
          reservedStock: 0,
          availableStock: 5,
          deficit: 15,
        });
      }
    });

    it('debe rechazar la reversión si las unidades están comprometidas en reservas activas de e-commerce o retiro en tienda', async () => {
      const mockPurchase: Partial<SupplierPurchase> = {
        id: 'purchase-reserved',
        reference: 'CP-0003',
        status: PurchaseStatus.COMPLETED,
        deletedAt: null,
        inventoryId: 'inv-1',
        items: [
          {
            id: 'item-1',
            purchaseId: 'purchase-reserved',
            sku: 'SKU-SHIRT-S-RED',
            quantity: 10,
            inventoryDetailId: 'detail-res',
            unitCost: 18,
            subtotal: 180,
            size: 'S',
            color: '#FF0000',
            createdAt: new Date(),
            purchase: null as any,
          },
        ],
      };

      mockPurchaseRepo.findOne.mockResolvedValue(mockPurchase);

      // Físico = 10, pero 6 unidades están en reserva activa.
      // Disponible neto = 10 - 6 = 4 < 10 requeridos.
      mockQR.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM inventory_details')) {
          return [
            {
              id: 'detail-res',
              stock: 10,
              branch_id: 'branch-1',
              inventory_id: 'inv-1',
              sku: 'SKU-SHIRT-S-RED',
            },
          ];
        }
        if (sql.includes('FROM inventory_reservations')) {
          return [{ total_reserved: '6' }];
        }
        return [];
      });

      try {
        await service.softDelete('purchase-reserved', 'user-1');
        fail('Debería haber lanzado PurchaseReversalConflictException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(PurchaseReversalConflictException);
        expect(err.conflictDetails).toMatchObject({
          sku: 'SKU-SHIRT-S-RED',
          reversalQuantity: 10,
          physicalStock: 10,
          reservedStock: 6,
          availableStock: 4,
          deficit: 6,
        });
      }
    });

    it('debe lanzar NotFoundException si la compra no existe', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue(null);

      await expect(
        service.softDelete('purchase-missing', 'user-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe ser idempotente si la compra ya fue anulada previamente', async () => {
      const mockAlreadyReversed: Partial<SupplierPurchase> = {
        id: 'purchase-already-done',
        status: PurchaseStatus.REVERSED,
        deletedAt: new Date(),
        items: [],
      };

      mockPurchaseRepo.findOne.mockResolvedValue(mockAlreadyReversed);

      await expect(
        service.softDelete('purchase-already-done', 'user-1'),
      ).resolves.not.toThrow();
      expect(mockQR.connect).not.toHaveBeenCalled();
    });

    it('debe permitir devolución parcial a proveedor / nota de crédito sobre remanente disponible', async () => {
      const mockPurchase: Partial<SupplierPurchase> = {
        id: 'purchase-partial',
        reference: 'CP-0004',
        status: PurchaseStatus.COMPLETED,
        deletedAt: null,
        inventoryId: 'inv-1',
        items: [
          {
            id: 'item-partial',
            purchaseId: 'purchase-partial',
            sku: 'SKU-SHIRT-XL-BLUE',
            quantity: 10, // Compra original de 10
            inventoryDetailId: 'detail-partial',
            unitCost: 20,
            subtotal: 200,
            size: 'XL',
            color: '#0000FF',
            createdAt: new Date(),
            purchase: null as any,
          },
        ],
      };

      mockPurchaseRepo.findOne.mockResolvedValue(mockPurchase);

      // Físico = 7, Reservas = 2. Disponible = 5.
      // Se solicitan devolver 4 unidades al proveedor (4 <= 5 -> permitido)
      mockQR.query.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM inventory_details')) {
          return [
            {
              id: 'detail-partial',
              stock: 7,
              branch_id: 'branch-1',
              inventory_id: 'inv-1',
              sku: 'SKU-SHIRT-XL-BLUE',
            },
          ];
        }
        if (sql.includes('FROM inventory_reservations')) {
          return [{ total_reserved: '2' }];
        }
        if (sql.includes('UPDATE inventory_details')) {
          return [];
        }
        if (sql.includes('INSERT INTO inventory_movements')) {
          return [];
        }
        return [];
      });

      const result = await service.reversePurchase(
        'purchase-partial',
        {
          reason: 'Defecto de tela en 4 unidades',
          items: [{ inventoryDetailId: 'detail-partial', quantity: 4 }],
        },
        'user-1',
      );

      expect(result).toBeDefined();
      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });
  });
});
