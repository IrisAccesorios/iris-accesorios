import { Test, TestingModule } from '@nestjs/testing';
import { NeonStorageService } from '../storage/neon-storage.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  NotFoundException,
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PurchasesService } from './purchases.service';
import { SupplierPurchase } from './entities/supplier-purchase.entity';
import { SupplierPurchaseItem } from './entities/supplier-purchase-item.entity';
import { PurchaseStatus } from './enums/purchase-status.enum';

const mockQR = {
  connect: jest.fn().mockResolvedValue(undefined),
  startTransaction: jest.fn().mockResolvedValue(undefined),
  commitTransaction: jest.fn().mockResolvedValue(undefined),
  rollbackTransaction: jest.fn().mockResolvedValue(undefined),
  release: jest.fn().mockResolvedValue(undefined),
  manager: {
    create: jest.fn().mockImplementation((entityClass, data) => data),
    save: jest.fn().mockImplementation(async (entityClass, data) => ({
      id: 'purchase-1',
      ...data,
    })),
    createQueryBuilder: jest.fn().mockReturnValue({
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    }),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
  },
  query: jest.fn(),
};

const mockDataSource = {
  createQueryRunner: jest.fn(() => mockQR),
};

const mockPurchaseRepo = {
  findOne: jest.fn().mockResolvedValue({
    id: 'purchase-1',
    items: [],
    supplier: { id: 'supplier-1', name: 'Mock Supplier' },
    createdByUser: { id: 'user-1', firstName: 'Admin', lastName: 'ERP' },
  }),
  createQueryBuilder: jest.fn(() => ({
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
  })),
};

const mockItemRepo = {};

describe('PurchasesService', () => {
  let service: PurchasesService;

  beforeEach(async () => {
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
          useValue: mockItemRepo,
        },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get<PurchasesService>(PurchasesService);
    jest.clearAllMocks();
  });

  describe('createNuevoProducto', () => {
    it('crea compra de nuevo producto exitosamente', async () => {
      mockQR.query.mockImplementation(async (query: string, params: any[]) => {
        if (query.includes('FROM suppliers')) {
          return [{ id: 'supplier-1', deleted_at: null }];
        }
        if (query.includes('FROM categories')) {
          return [{ id: 1 }];
        }
        if (query.includes('FROM supplier_purchases')) {
          return []; // no duplicates
        }
        if (query.includes('INSERT INTO inventories')) {
          return [{ id: 'inv-1' }];
        }
        if (query.includes('INSERT INTO inventory_details')) {
          return [{ id: 'detail-1' }];
        }
        return [];
      });

      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: new Date(),
        productName: 'Camisa Test',
        brand: 'Brand Test',
        categoryId: 1,
        variants: [
          { size: 'M', color: '#000000', quantity: 10, unitCost: 15.5 },
        ],
      };

      const result = await service.createNuevoProducto(dto as any, 'user-1');
      expect(result).toBeDefined();
      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });

    it('lanza NotFoundException si el proveedor no existe', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers')) {
          return []; // not found
        }
        return [];
      });

      const dto = {
        supplierId: 'bad-supplier',
        purchaseDate: new Date(),
        productName: 'Camisa Test',
        brand: 'Brand Test',
        categoryId: 1,
        variants: [
          { size: 'M', color: '#000000', quantity: 10, unitCost: 15.5 },
        ],
      };

      await expect(
        service.createNuevoProducto(dto as any, 'user-1'),
      ).rejects.toThrow(NotFoundException);
      expect(mockQR.rollbackTransaction).toHaveBeenCalled();
    });

    it('QA-06: calcula exactamente totalQuantity y totalAmount con distintas filas y costos', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers')) return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM categories')) return [{ id: 1 }];
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('INSERT INTO inventories')) return [{ id: 'inv-1' }];
        if (query.includes('INSERT INTO inventory_details')) return [{ id: 'detail-1' }];
        return [];
      });

      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        productName: 'Pantalón Chino',
        brand: 'Zara',
        categoryId: 1,
        catalogContext: 'a',
        invoiceUrl: 'https://cdn.erp.com/invoices/fac-01.pdf',
        variants: [
          { size: 'S', color: '#FFFFFF', quantity: 3, unitCost: 10.25 },
          { size: 'M', color: '#000000', quantity: 5, unitCost: 20.5 },
          { size: 'L', color: '#FF0000', quantity: 2, unitCost: 15.0 },
        ],
      };

      await service.createNuevoProducto(dto as any, 'user-1');

      expect(mockQR.manager.create).toHaveBeenCalledWith(
        SupplierPurchase,
        expect.objectContaining({
          totalQuantity: 10,
          totalAmount: 163.25,
          invoiceUrl: 'https://cdn.erp.com/invoices/fac-01.pdf',
        }),
      );
      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });

    it('debe rechazar variantes duplicadas en el mismo payload', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers')) return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM categories')) return [{ id: 1 }];
        return [];
      });

      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        productName: 'Camisa Duplicada',
        brand: 'Zara',
        categoryId: 1,
        variants: [
          { size: 'M', color: '#000000', quantity: 2, unitCost: 10 },
          { size: 'M', color: '#000000', quantity: 3, unitCost: 10 },
        ],
      };

      await expect(
        service.createNuevoProducto(dto as any, 'user-1'),
      ).rejects.toThrow(UnprocessableEntityException);
      expect(mockQR.rollbackTransaction).toHaveBeenCalled();
    });

    it('debe validar atributos por catálogo y rechazar atributos no aprobados', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers')) return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM categories')) return [{ id: 1 }];
        return [];
      });

      // Atributo no aprobado en BE-IRISFIX-02 (destination)
      const dtoUnapproved = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        productName: 'Camisa Inválida',
        brand: 'Zara',
        categoryId: 1,
        variants: [
          { size: 'M', color: '#000000', quantity: 2, unitCost: 10, destination: 'Bodega Norte' },
        ],
      };
      await expect(
        service.createNuevoProducto(dtoUnapproved as any, 'user-1'),
      ).rejects.toThrow(UnprocessableEntityException);

      // Atributo ajeno al catálogo A (material)
      const dtoForeign = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        productName: 'Camisa Foreign',
        brand: 'Zara',
        categoryId: 1,
        catalogContext: 'a',
        variants: [
          { size: 'M', color: '#000000', quantity: 2, unitCost: 10, material: 'Gold' },
        ],
      };
      await expect(
        service.createNuevoProducto(dtoForeign as any, 'user-1'),
      ).rejects.toThrow(UnprocessableEntityException);

      // Género no permitido en catálogo B
      const dtoBWithGender = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        productName: 'Anillo Oro',
        brand: 'Iris Joyas',
        categoryId: 2,
        gender: 'MALE',
        catalogContext: 'b',
        variants: [
          { material: 'Gold', colorBase: '#FFD700', quantity: 2, unitCost: 50 },
        ],
      };
      await expect(
        service.createNuevoProducto(dtoBWithGender as any, 'user-1'),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('permite factura opcional omitida (null) en la compra', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers')) return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM categories')) return [{ id: 1 }];
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('INSERT INTO inventories')) return [{ id: 'inv-1' }];
        if (query.includes('INSERT INTO inventory_details')) return [{ id: 'detail-1' }];
        return [];
      });

      const dtoWithoutInvoice = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        productName: 'Camisa Sin Factura',
        brand: 'Zara',
        categoryId: 1,
        catalogContext: 'a',
        invoiceUrl: null,
        variants: [
          { size: 'M', color: '#000000', quantity: 5, unitCost: 10 },
        ],
      };

      await service.createNuevoProducto(dtoWithoutInvoice as any, 'user-1');

      expect(mockQR.manager.create).toHaveBeenCalledWith(
        SupplierPurchase,
        expect.objectContaining({
          invoiceUrl: null,
        }),
      );
      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });

    it('realiza rollback completo ante falla intermedia en inserción de inventario', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers')) return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM categories')) return [{ id: 1 }];
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('INSERT INTO inventories')) {
          throw new Error('Falla de base de datos en inventories');
        }
        return [];
      });

      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        productName: 'Camisa Error',
        brand: 'Zara',
        categoryId: 1,
        variants: [
          { size: 'M', color: '#000000', quantity: 5, unitCost: 10 },
        ],
      };

      await expect(
        service.createNuevoProducto(dto as any, 'user-1'),
      ).rejects.toThrow('Falla de base de datos en inventories');

      expect(mockQR.rollbackTransaction).toHaveBeenCalled();
      expect(mockQR.commitTransaction).not.toHaveBeenCalled();
      expect(mockQR.release).toHaveBeenCalled();
    });
  });

  describe('createReabastecimiento', () => {
    it('lanza NotFoundException si el proveedor no existe', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers')) {
          return [];
        }
        return [];
      });

      const dto = {
        supplierId: 'bad-supplier',
        purchaseDate: new Date(),
        inventoryId: 'inv-1',
        existingVariants: [
          { inventoryDetailId: 'detail-1', quantity: 5, unitCost: 10 },
        ],
        newVariants: [],
      };

      await expect(
        service.createReabastecimiento(dto as any, 'user-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
