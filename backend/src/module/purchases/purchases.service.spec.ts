import { Test, TestingModule } from '@nestjs/testing';
import { NeonStorageService } from '../storage/neon-storage.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  NotFoundException,
  BadRequestException,
  UnprocessableEntityException,
  ConflictException,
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
  query: jest.fn(),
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
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM categories')) return [{ id: 1 }];
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('INSERT INTO inventories')) return [{ id: 'inv-1' }];
        if (query.includes('INSERT INTO inventory_details'))
          return [{ id: 'detail-1' }];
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

      await service.createNuevoProducto(dto, 'user-1');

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
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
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
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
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
          {
            size: 'M',
            color: '#000000',
            quantity: 2,
            unitCost: 10,
            destination: 'Bodega Norte',
          },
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
          {
            size: 'M',
            color: '#000000',
            quantity: 2,
            unitCost: 10,
            material: 'Gold',
          },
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
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM categories')) return [{ id: 1 }];
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('INSERT INTO inventories')) return [{ id: 'inv-1' }];
        if (query.includes('INSERT INTO inventory_details'))
          return [{ id: 'detail-1' }];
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
        variants: [{ size: 'M', color: '#000000', quantity: 5, unitCost: 10 }],
      };

      await service.createNuevoProducto(dtoWithoutInvoice, 'user-1');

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
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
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
        variants: [{ size: 'M', color: '#000000', quantity: 5, unitCost: 10 }],
      };

      await expect(
        service.createNuevoProducto(dto as any, 'user-1'),
      ).rejects.toThrow('Falla de base de datos en inventories');

      expect(mockQR.rollbackTransaction).toHaveBeenCalled();
      expect(mockQR.commitTransaction).not.toHaveBeenCalled();
      expect(mockQR.release).toHaveBeenCalled();
    });
  });

  describe('getRestockPreview', () => {
    it('devuelve existencias diferenciadas: físico, reservado y disponible con currentUnitCost', async () => {
      mockDataSource.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM inventories')) {
          return [
            {
              id: 'inv-1',
              productName: 'Remera Polo',
              brand: 'Lacoste',
              categoryId: 1,
              categoryName: 'Ropa',
            },
          ];
        }
        if (query.includes('FROM inventory_details')) {
          return [
            {
              inventoryDetailId: 'det-1',
              sku: 'REM-001',
              size: 'M',
              color: '#FFFFFF',
              physicalStock: 10,
              currentStock: 10,
              currentUnitCost: 25.5,
              reservedStock: 3,
              availableStock: 7,
            },
          ];
        }
        return [];
      });

      const res = await service.getRestockPreview('inv-1');
      expect(res.statusCode).toBe(200);
      expect(res.data.inventory.id).toBe('inv-1');
      expect(res.data.details).toHaveLength(1);
      expect(res.data.details[0]).toEqual({
        inventoryDetailId: 'det-1',
        sku: 'REM-001',
        size: 'M',
        color: '#FFFFFF',
        material: null,
        colorBase: null,
        colorDetail: null,
        physicalStock: 10,
        currentStock: 10,
        reservedStock: 3,
        availableStock: 7,
        currentUnitCost: 25.5,
      });
    });

    it('lanza NotFoundException si el inventario no existe', async () => {
      mockDataSource.query.mockResolvedValue([]);
      await expect(
        service.getRestockPreview('inv-nonexistent'),
      ).rejects.toThrow(NotFoundException);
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

    it('QA-08: rechaza si inventoryDetailId pertenece a otro inventario con ConflictException', async () => {
      mockQR.query.mockImplementation(async (query: string, params: any[]) => {
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM inventories'))
          return [
            {
              id: 'inv-1',
              product_name: 'Camisa',
              brand: 'Zara',
              category_id: 1,
            },
          ];
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [
            {
              id: 'detail-foreign',
              inventory_id: 'inv-OTHER',
              stock: 10,
              sku: 'CAM-001',
            },
          ];
        }
        return [];
      });

      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        inventoryId: 'inv-1',
        existingVariants: [
          { inventoryDetailId: 'detail-foreign', quantity: 5, unitCost: 12 },
        ],
        newVariants: [],
      };

      await expect(
        service.createReabastecimiento(dto as any, 'user-1'),
      ).rejects.toThrow(
        new ConflictException(
          'El detalle detail-foreign no pertenece al inventario inv-1',
        ),
      );
      expect(mockQR.rollbackTransaction).toHaveBeenCalled();
    });

    it('rechaza filas duplicadas en existingVariants en el payload', async () => {
      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        inventoryId: 'inv-1',
        existingVariants: [
          { inventoryDetailId: 'detail-1', quantity: 2, unitCost: 10 },
          { inventoryDetailId: 'detail-1', quantity: 3, unitCost: 10 },
        ],
      };

      await expect(
        service.createReabastecimiento(dto as any, 'user-1'),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('rechaza si allowNewVariants es false y se envían newVariants', async () => {
      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        inventoryId: 'inv-1',
        allowNewVariants: false,
        existingVariants: [
          { inventoryDetailId: 'detail-1', quantity: 2, unitCost: 10 },
        ],
        newVariants: [
          { size: 'XL', color: '#000000', quantity: 1, unitCost: 10 },
        ],
      };

      await expect(
        service.createReabastecimiento(dto as any, 'user-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('QA-07: ejecuta reabastecimiento mixto (existente + nueva) incrementando stock una sola vez y calculando totales exactos', async () => {
      mockQR.query.mockImplementation(async (query: string, params: any[]) => {
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM inventories')) {
          return [
            {
              id: 'inv-1',
              product_name: 'Camisa',
              brand: 'Zara',
              category_id: 1,
            },
          ];
        }
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [
            {
              id: 'detail-1',
              inventory_id: 'inv-1',
              stock: 10,
              sku: 'CAM-001',
              size: 'M',
              color: '#FFFFFF',
            },
          ];
        }
        if (query.includes('FROM inventory_details WHERE inventory_id = $1')) {
          return []; // no collision for new variants
        }
        if (query.includes('INSERT INTO inventory_details')) {
          return [{ id: 'detail-new-1' }];
        }
        return [];
      });

      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        inventoryId: 'inv-1',
        existingVariants: [
          { inventoryDetailId: 'detail-1', quantity: 5, unitCost: 10.5 },
        ],
        newVariants: [
          { size: 'L', color: '#000000', quantity: 3, unitCost: 12.0 },
        ],
      };

      await service.createReabastecimiento(dto, 'user-1');

      // Total cantidad = 5 + 3 = 8; Total monto = 5 * 10.5 + 3 * 12.0 = 52.5 + 36.0 = 88.5
      expect(mockQR.manager.create).toHaveBeenCalledWith(
        SupplierPurchase,
        expect.objectContaining({
          totalQuantity: 8,
          totalAmount: 88.5,
          inventoryId: 'inv-1',
        }),
      );

      // Verifica incremento stock de variante existente (10 + 5 = 15)
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringContaining(
          'UPDATE inventory_details\n           SET stock = $1, unit_cost = $2',
        ),
        [15, 10.5, 'detail-1'],
      );

      // Verifica movimiento de entrada para existente
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO inventory_movements'),
        expect.arrayContaining(['detail-1', 5, 10, 15, 'purchase-1', 'user-1']),
      );

      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });

    it('realiza rollback transaccional si falla la creación de nueva variante', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM inventories')) {
          return [
            {
              id: 'inv-1',
              product_name: 'Camisa',
              brand: 'Zara',
              category_id: 1,
            },
          ];
        }
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [
            {
              id: 'detail-1',
              inventory_id: 'inv-1',
              stock: 10,
              sku: 'CAM-001',
              size: 'M',
              color: '#FFFFFF',
            },
          ];
        }
        if (query.includes('INSERT INTO inventory_details')) {
          throw new Error('Falla en BD al insertar nueva variante');
        }
        return [];
      });

      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        inventoryId: 'inv-1',
        existingVariants: [
          { inventoryDetailId: 'detail-1', quantity: 2, unitCost: 10 },
        ],
        newVariants: [
          { size: 'L', color: '#000000', quantity: 3, unitCost: 12 },
        ],
      };

      await expect(
        service.createReabastecimiento(dto as any, 'user-1'),
      ).rejects.toThrow('Falla en BD al insertar nueva variante');

      expect(mockQR.rollbackTransaction).toHaveBeenCalled();
      expect(mockQR.commitTransaction).not.toHaveBeenCalled();
      expect(mockQR.release).toHaveBeenCalled();
    });
  });

  describe('updatePurchase', () => {
    const existingPurchase = {
      id: 'p-1',
      supplierId: 'supplier-1',
      purchaseDate: '2026-08-16',
      productName: 'Polo Shirt',
      brand: 'Lacoste',
      categoryId: 1,
      gender: 'UNISEX',
      invoiceUrl: 'https://cdn.erp.com/old.pdf',
      inventoryId: 'inv-1',
      items: [
        {
          id: 'item-1',
          sku: 'POLO-001',
          size: 'M',
          color: '#000000',
          quantity: 10,
          unitCost: 20,
          inventoryDetailId: 'det-1',
        },
        {
          id: 'item-2',
          sku: 'POLO-002',
          size: 'L',
          color: '#FFFFFF',
          quantity: 5,
          unitCost: 20,
          inventoryDetailId: 'det-2',
        },
      ],
    };

    it('rechaza campos inmutables (type, reference, status, sku) con BadRequestException', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue(existingPurchase);

      await expect(
        service.updatePurchase(
          'p-1',
          { type: 'REABASTECIMIENTO' } as any,
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updatePurchase(
          'p-1',
          { reference: 'CP-9999' } as any,
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updatePurchase('p-1', { status: 'CANCELLED' } as any, 'user-1'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updatePurchase(
          'p-1',
          {
            variants: [{ id: 'item-1', sku: 'POLO-CHANGED' } as any],
          },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rechaza atributos no aprobados (destination, invoiceNumber) con UnprocessableEntityException', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue(existingPurchase);

      await expect(
        service.updatePurchase(
          'p-1',
          { destination: 'Bodega 2' } as any,
          'user-1',
        ),
      ).rejects.toThrow(UnprocessableEntityException);

      await expect(
        service.updatePurchase(
          'p-1',
          {
            variants: [{ id: 'item-1', invoiceNumber: 'F001-999' } as any],
          },
          'user-1',
        ),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('QA-09: Editar cantidad 10 -> 13 aplica incremento físico +3, no +13', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue(existingPurchase);
      mockQR.query.mockImplementation(async (query: string, params: any[]) => {
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [{ id: 'det-1', stock: 10 }];
        }
        if (query.includes('FROM inventory_reservations')) {
          return [{ total_reserved: 0 }];
        }
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          return [{ total_quantity: 18, total_amount: 360 }];
        }
        return [];
      });

      const dto = {
        variants: [{ id: 'item-1', quantity: 13 }],
      };

      await service.updatePurchase('p-1', dto, 'user-1');

      // Verifica que el UPDATE a inventory_details sumó el delta (+3 -> 13)
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE inventory_details'),
        expect.arrayContaining([13, 'det-1']),
      );

      // Verifica que inventory_movements registró solo la diferencia (+3), no +13
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO inventory_movements'),
        expect.arrayContaining([
          'det-1',
          'Entrada',
          3,
          10,
          13,
          'p-1',
          'user-1',
        ]),
      );

      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });

    it('QA-10: Editar cantidad 13 -> 8 con reservas activas bloquea con 409 si compromete y permite si hay margen', async () => {
      const purchaseWith13 = {
        ...existingPurchase,
        items: [
          {
            id: 'item-1',
            sku: 'POLO-001',
            size: 'M',
            color: '#000000',
            quantity: 13,
            unitCost: 20,
            inventoryDetailId: 'det-1',
          },
        ],
      };
      mockPurchaseRepo.findOne.mockResolvedValue(purchaseWith13);

      // Caso A: reservas activas = 10, stockAfter = 8 (compromete reservas -> HTTP 409)
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [{ id: 'det-1', stock: 13 }];
        }
        if (query.includes('FROM inventory_reservations')) {
          return [{ total_reserved: 10 }];
        }
        return [];
      });

      await expect(
        service.updatePurchase(
          'p-1',
          { variants: [{ id: 'item-1', quantity: 8 }] } as any,
          'user-1',
        ),
      ).rejects.toThrow(ConflictException);
      expect(mockQR.rollbackTransaction).toHaveBeenCalled();

      // Caso B: reservas activas = 5, stockAfter = 8 (hay margen 8 >= 5 -> permite)
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [{ id: 'det-1', stock: 13 }];
        }
        if (query.includes('FROM inventory_reservations')) {
          return [{ total_reserved: 5 }];
        }
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          return [{ total_quantity: 8, total_amount: 160 }];
        }
        return [];
      });

      await service.updatePurchase(
        'p-1',
        { variants: [{ id: 'item-1', quantity: 8 }] },
        'user-1',
      );

      // Verifica movimiento Ajuste de 5 (delta 13 - 8)
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO inventory_movements'),
        expect.arrayContaining(['det-1', 'Ajuste', 5, 13, 8, 'p-1', 'user-1']),
      );
      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });

    it('QA-11: Editar solo costo, proveedor o factura no genera movimientos de inventario', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue(existingPurchase);
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [{ id: 'det-1', stock: 10 }];
        }
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          return [{ total_quantity: 15, total_amount: 350 }];
        }
        return [];
      });

      const dto = {
        variants: [
          { id: 'item-1', unitCost: 25 }, // Solo costo cambió
        ],
      };

      await service.updatePurchase('p-1', dto, 'user-1');

      // Verifica que NUNCA se llamó a INSERT INTO inventory_movements
      expect(mockQR.query).not.toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO inventory_movements'),
        expect.anything(),
      );
      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });

    it('QA-12: invoiceUrl omitido conserva, nueva URL reemplaza y null retira', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue(existingPurchase);
      mockQR.query.mockImplementation(async (query: string) => {
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          return [{ total_quantity: 15, total_amount: 300 }];
        }
        return [];
      });

      // 1. invoiceUrl omitido -> UPDATE supplier_purchases no debe incluir invoice_url
      await service.updatePurchase('p-1', { brand: 'Puma' }, 'user-1');
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringMatching(
          /UPDATE supplier_purchases SET brand = \$2 WHERE id = \$1/,
        ),
        ['p-1', 'Puma'],
      );

      // 2. nueva URL -> reemplaza
      await service.updatePurchase(
        'p-1',
        { invoiceUrl: 'https://cdn.erp.com/new-invoice.pdf' },
        'user-1',
      );
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringMatching(/invoice_url = \$2/),
        ['p-1', 'https://cdn.erp.com/new-invoice.pdf'],
      );

      // 3. null -> retira
      await service.updatePurchase('p-1', { invoiceUrl: null }, 'user-1');
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringMatching(/invoice_url = \$2/),
        ['p-1', null],
      );
    });

    it('conserva filas omitidas y permite retiro explícito mediante removedItemIds', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue(existingPurchase);
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [{ id: 'det-2', stock: 5 }];
        }
        if (query.includes('FROM inventory_reservations')) {
          return [{ total_reserved: 0 }];
        }
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          return [{ total_quantity: 10, total_amount: 200 }];
        }
        return [];
      });

      // Retiro explícito de item-2; item-1 no se envía en variants (se omite)
      const dto = {
        removedItemIds: ['item-2'],
      };

      await service.updatePurchase('p-1', dto, 'user-1');

      // item-2 debe ser eliminado explícitamente de supplier_purchase_items
      expect(mockQR.query).toHaveBeenCalledWith(
        'DELETE FROM supplier_purchase_items WHERE id = $1',
        ['item-2'],
      );

      // item-1 (omitido) NUNCA debe ser eliminado
      expect(mockQR.query).not.toHaveBeenCalledWith(
        'DELETE FROM supplier_purchase_items WHERE id = $1',
        ['item-1'],
      );

      expect(mockQR.commitTransaction).toHaveBeenCalled();
    });
  });

  describe('Integridad Transaccional, Conciliación y Ledger (BE-IRISFIX-08)', () => {
    it('QA-13: Fallo forzado a mitad de transacción ejecuta rollback total de cabecera, ítems, inventario y movimientos', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue({
        id: 'p-1',
        supplierId: 'supplier-1',
        inventoryId: 'inv-1',
        items: [
          {
            id: 'item-1',
            quantity: 10,
            unitCost: 15,
            inventoryDetailId: 'det-1',
          },
        ],
      });

      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [{ id: 'det-1', stock: 10 }];
        }
        if (query.includes('FROM inventory_reservations')) {
          return [{ total_reserved: 0 }];
        }
        if (query.includes('INSERT INTO inventory_movements')) {
          throw new Error(
            'Fallo simulado a mitad de transacción en inventory_movements',
          );
        }
        return [];
      });

      const dto = {
        variants: [{ id: 'item-1', quantity: 15 }],
      };

      await expect(
        service.updatePurchase('p-1', dto as any, 'user-1'),
      ).rejects.toThrow(
        'Fallo simulado a mitad de transacción en inventory_movements',
      );

      expect(mockQR.rollbackTransaction).toHaveBeenCalled();
      expect(mockQR.commitTransaction).not.toHaveBeenCalled();
      expect(mockQR.release).toHaveBeenCalled();
    });

    it('QA-14: Dos intentos simultáneos con mismos datos detectan doble envío y bloquean reintento', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM categories')) return [{ id: 1 }];
        return [];
      });

      // Simular que checkDuplicatePurchase encuentra una compra idéntica < 30s
      mockQR.manager.createQueryBuilder.mockReturnValueOnce({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({ id: 'purchase-duplicate' }),
      } as any);

      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        productName: 'Camisa Concurrente',
        brand: 'Zara',
        categoryId: 1,
        variants: [{ size: 'M', color: '#000000', quantity: 5, unitCost: 10 }],
      };

      await expect(
        service.createNuevoProducto(dto as any, 'user-1'),
      ).rejects.toThrow(ConflictException);
      expect(mockQR.rollbackTransaction).toHaveBeenCalled();
    });

    it('QA-14: validateAndLockInventoryDetails adquiere bloqueos en orden canónico determinista ASC para prevenir deadlocks', async () => {
      mockQR.query.mockImplementation(async (query: string, params: any[]) => {
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
        if (
          query.includes(
            'FROM inventories WHERE id = $1 AND deleted_at IS NULL',
          )
        ) {
          return [
            {
              id: 'inv-1',
              product_name: 'Camisa',
              brand: 'Zara',
              category_id: 1,
            },
          ];
        }
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [
            {
              id: params[0],
              inventory_id: 'inv-1',
              stock: 10,
              sku: `SKU-${params[0]}`,
            },
          ];
        }
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          return [{ total_quantity: 4, total_amount: 40 }];
        }
        return [];
      });

      // Pasamos los IDs desordenados: 'det-Z', 'det-A', 'det-M'
      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        inventoryId: 'inv-1',
        existingVariants: [
          { inventoryDetailId: 'det-Z', quantity: 1, unitCost: 10 },
          { inventoryDetailId: 'det-A', quantity: 2, unitCost: 10 },
          { inventoryDetailId: 'det-M', quantity: 1, unitCost: 10 },
        ],
      };

      await service.createReabastecimiento(dto, 'user-1');

      // Verifica que primero bloqueó el inventario padre
      expect(mockQR.query).toHaveBeenCalledWith(
        'SELECT id FROM inventories WHERE id = $1 FOR UPDATE',
        ['inv-1'],
      );

      // Y que las consultas de bloqueo a detalles fueron llamadas estrictamente en orden ASC: 'det-A', 'det-M', 'det-Z'
      const detailLockCalls = mockQR.query.mock.calls.filter((c: any[]) =>
        c[0].includes('FROM inventory_details WHERE id = $1 FOR UPDATE'),
      );
      expect(detailLockCalls.map((c: any[]) => c[1][0])).toEqual([
        'det-A',
        'det-M',
        'det-Z',
      ]);
    });

    it('Conciliación exacta: recalcula totalQuantity y totalAmount desde las filas persistidas en BD', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers'))
          return [{ id: 'supplier-1', deleted_at: null }];
        if (query.includes('FROM categories')) return [{ id: 1 }];
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('INSERT INTO inventories')) return [{ id: 'inv-1' }];
        if (query.includes('INSERT INTO inventory_details'))
          return [{ id: 'detail-1' }];
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          // Totales calculados en BD
          return [{ total_quantity: 10, total_amount: 155.5 }];
        }
        return [];
      });

      const dto = {
        supplierId: 'supplier-1',
        purchaseDate: '2026-08-16',
        productName: 'Camisa Conciliada',
        brand: 'Zara',
        categoryId: 1,
        variants: [
          { size: 'M', color: '#000000', quantity: 10, unitCost: 15.55 },
        ],
      };

      await service.createNuevoProducto(dto, 'user-1');

      // Verifica que se ejecutó UPDATE supplier_purchases con los totales de la consulta SQL persistida
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringContaining(
          'UPDATE supplier_purchases\n         SET total_quantity = $1, total_amount = $2',
        ),
        [10, 155.5, 'purchase-1'],
      );
    });

    it('Inmutabilidad del ledger: correcciones no modifican ni eliminan movimientos históricos', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue({
        id: 'p-1',
        supplierId: 'supplier-1',
        inventoryId: 'inv-1',
        items: [
          {
            id: 'item-1',
            quantity: 10,
            unitCost: 20,
            inventoryDetailId: 'det-1',
          },
        ],
      });

      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [{ id: 'det-1', stock: 10 }];
        }
        if (query.includes('FROM inventory_reservations')) {
          return [{ total_reserved: 0 }];
        }
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          return [{ total_quantity: 12, total_amount: 240 }];
        }
        return [];
      });

      const dto = {
        variants: [{ id: 'item-1', quantity: 12 }],
      };

      await service.updatePurchase('p-1', dto, 'user-1');

      // Jamás se debe emitir UPDATE o DELETE sobre inventory_movements
      expect(mockQR.query).not.toHaveBeenCalledWith(
        expect.stringMatching(/UPDATE\s+inventory_movements/i),
        expect.anything(),
      );
      expect(mockQR.query).not.toHaveBeenCalledWith(
        expect.stringMatching(/DELETE\s+FROM\s+inventory_movements/i),
        expect.anything(),
      );

      // Solo se hace INSERT (append-only ledger)
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringMatching(/INSERT INTO inventory_movements/),
        expect.anything(),
      );
    });
  });

  describe('FIX-IRIS-VARIANTS: material, colorBase y colorDetail reales e identidad de variante', () => {
    it('createNuevoProducto debe crear Oro/Dorado/Rojo y Oro/Dorado/Azul como dos variantes independientes sin reutilizar size/color', async () => {
      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM suppliers')) return [{ id: 'sup-1' }];
        if (query.includes('FROM categories')) return [{ id: 2 }];
        if (query.includes('FROM supplier_purchases')) return [];
        if (query.includes('INSERT INTO inventories')) {
          return [{ id: 'inv-iris-1' }];
        }
        if (query.includes('INSERT INTO inventory_details')) {
          return [{ id: `det-${Math.random()}` }];
        }
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          return [{ total_quantity: 13, total_amount: 406 }];
        }
        return [];
      });

      const createdItems: any[] = [];
      mockQR.manager.create.mockImplementation((_cls: any, obj: any) => obj);
      mockQR.manager.save.mockImplementation(async (_cls: any, entity: any) => {
        if (Array.isArray(entity)) {
          const saved = entity.map((e, idx) => ({
            ...e,
            id: `item-${idx + 1}`,
          }));
          createdItems.push(...saved);
          return saved;
        }
        return { ...entity, id: 'purchase-iris-1' };
      });
      mockPurchaseRepo.findOne.mockImplementation(async () => ({
        id: 'purchase-iris-1',
        reference: 'CP-0099',
        type: 'NUEVO_PRODUCTO',
        productName: 'Aretes Iris',
        brand: 'Iris',
        categoryId: 2,
        gender: null,
        purchaseDate: '2026-11-24',
        totalAmount: 406,
        totalQuantity: 13,
        invoiceUrl: null,
        status: 'COMPLETED',
        inventoryId: 'inv-iris-1',
        supplierId: 'sup-1',
        createdBy: 'user-1',
        createdAt: new Date(),
        deletedAt: null,
        items: createdItems.map((ci, idx) => ({
          ...ci,
          inventoryDetailId: `det-${idx + 1}`,
        })),
      }));

      const dto: any = {
        supplierId: 'sup-1',
        purchaseDate: '2026-11-24',
        productName: 'Aretes Iris',
        categoryId: 2,
        brand: 'Iris',
        catalogContext: 'b',
        variants: [
          {
            material: 'Oro',
            colorBase: 'Dorado',
            colorDetail: 'Rojo',
            quantity: 5,
            unitCost: 30,
          },
          {
            material: 'Oro',
            colorBase: 'Dorado',
            colorDetail: 'Azul',
            quantity: 8,
            unitCost: 32,
          },
        ],
      };

      const res = await service.createNuevoProducto(dto, 'user-1');

      expect(res.items).toHaveLength(2);
      expect(res.items[0]).toMatchObject({
        size: null,
        color: null,
        material: 'Oro',
        colorBase: 'Dorado',
        colorDetail: 'Rojo',
      });
      expect(res.items[1]).toMatchObject({
        size: null,
        color: null,
        material: 'Oro',
        colorBase: 'Dorado',
        colorDetail: 'Azul',
      });
    });

    it('updatePurchase modificando solo unitCost actualiza costo/totales y conserva intactos los atributos actuales de inventory_details frente a datos históricos de supplier_purchase_items', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue({
        id: 'p-iris-1',
        reference: 'CP-0099',
        type: 'NUEVO_PRODUCTO',
        status: 'COMPLETED',
        productName: 'Aretes Iris',
        brand: 'Iris',
        categoryId: 2,
        gender: null,
        purchaseDate: '2026-11-24',
        supplierId: 'sup-1',
        inventoryId: 'inv-iris-1',
        items: [
          {
            id: 'item-1',
            sku: 'ARE-1',
            // Datos históricos legados en supplier_purchase_items que no deben sobrescribir inventory_details
            size: 'Gold',
            color: '#FFD700',
            material: null,
            colorBase: null,
            colorDetail: null,
            quantity: 5,
            unitCost: 30,
            subtotal: 150,
            inventoryDetailId: 'det-1',
          },
        ],
      } as any);

      mockQR.query.mockImplementation(async (query: string) => {
        if (query.includes('FROM inventory_details WHERE id = $1 FOR UPDATE')) {
          return [{ id: 'det-1', stock: 5 }];
        }
        if (
          query.includes('FROM supplier_purchase_items WHERE purchase_id = $1')
        ) {
          return [{ total_quantity: 5, total_amount: 175 }];
        }
        return [];
      });

      await service.updatePurchase(
        'p-iris-1',
        { variants: [{ id: 'item-1', unitCost: 35 }] },
        'user-1',
      );

      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringMatching(
          /UPDATE supplier_purchase_items\s+SET quantity = \$1, unit_cost = \$2, subtotal = \$3/i,
        ),
        [5, 35, 175, 'item-1'],
      );
      expect(mockQR.query).toHaveBeenCalledWith(
        expect.stringMatching(
          /UPDATE inventory_details\s+SET unit_cost = \$1, stock = \$2/i,
        ),
        [35, 5, 'det-1'],
      );
      expect(mockQR.query).not.toHaveBeenCalledWith(
        expect.stringMatching(
          /UPDATE inventory_details[\s\S]*SET[\s\S]*(size|color|material|color_base|color_detail)/i,
        ),
        expect.anything(),
      );
    });

    it('updatePurchase impide crear variante duplicada cuando la combinación material + colorBase + colorDetail ya existe en inventory_details', async () => {
      mockPurchaseRepo.findOne.mockResolvedValue({
        id: 'p-iris-2',
        reference: 'CP-0100',
        type: 'NUEVO_PRODUCTO',
        status: 'COMPLETED',
        productName: 'Pulsera Iris',
        brand: 'Iris',
        categoryId: 2,
        gender: null,
        purchaseDate: '2026-11-24',
        supplierId: 'sup-1',
        inventoryId: 'inv-iris-2',
        items: [
          {
            id: 'item-1',
            sku: 'PUL-1',
            size: null,
            color: null,
            material: 'Oro',
            colorBase: 'Dorado',
            colorDetail: 'Rojo',
            quantity: 5,
            unitCost: 30,
            subtotal: 150,
            inventoryDetailId: 'det-1',
          },
        ],
      } as any);

      mockQR.query.mockImplementation(async (query: string) => {
        if (
          query.includes('FROM inventory_details') &&
          query.includes('LOWER(TRIM(COALESCE(material')
        ) {
          return [{ id: 'det-existing' }];
        }
        return [];
      });

      await expect(
        service.updatePurchase(
          'p-iris-2',
          {
            variants: [
              { id: 'item-1', quantity: 5, unitCost: 30 },
              {
                material: ' oro ',
                colorBase: 'Dorado',
                colorDetail: 'Azul',
                quantity: 3,
                unitCost: 25,
              },
            ],
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(ConflictException);

      expect(mockQR.query).not.toHaveBeenCalledWith(
        expect.stringMatching(/INSERT INTO inventory_details/i),
        expect.anything(),
      );
    });
  });
});
