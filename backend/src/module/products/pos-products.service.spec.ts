import { Test, TestingModule } from '@nestjs/testing';
import { NeonStorageService } from '../storage/neon-storage.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  UnprocessableEntityException,
  NotFoundException,
} from '@nestjs/common';
import { ProductsService } from './products.service';
import { Product } from './entities/product.entity';
import { ProductStatus } from './enums/product-status.enum';
import {
  GetPosProductsQueryDto,
  SortOrder,
} from './dto/get-pos-products-query.dto';

describe('ProductsService - findPosProducts & findPosProductVariants', () => {
  let service: ProductsService;
  let repository: Repository<Product>;

  const mockQueryBuilder = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn(),
    getOne: jest.fn(),
  };

  const mockRepository = {
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
  };

  const mockDataSource = {
    createQueryRunner: jest.fn(),
    getRepository: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: NeonStorageService, useValue: { upload: jest.fn() } },
        {
          provide: getRepositoryToken(Product),
          useValue: mockRepository,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
    repository = module.get<Repository<Product>>(getRepositoryToken(Product));
    jest.clearAllMocks();
    mockRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);
  });

  describe('findPosProducts', () => {
    it('debe lanzar UnprocessableEntityException si minPrice > maxPrice', async () => {
      const queryDto: GetPosProductsQueryDto = {
        minPrice: 100,
        maxPrice: 50,
      };

      await expect(service.findPosProducts(queryDto)).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('debe consultar productos sin forzar isPublished = true y formatear salePrice con IVA incluido', async () => {
      const mockProduct: Partial<Product> = {
        id: 'prod-1',
        commercialName: 'Zapatos de Seguridad',
        description: 'Zapatos de trabajo pesado no publicados',
        salePrice: 89.99,
        discount: null,
        discountStartsAt: null,
        discountEndsAt: null,
        status: ProductStatus.DRAFT,
        isPublished: false,
        createdAt: new Date('2026-10-01'),
        images: [],
        tags: [],
        variantConfigs: [],
        inventory: {
          id: 'inv-1',
          stock: 50,
          mainImageUrl: 'http://localhost:3000/uploads/zapatos.jpg',
          category: { id: 2, nombre: 'Calzado Industrial' } as any,
          details: [
            {
              id: 'detail-1',
              sku: 'SKU-ZAP-42',
              size: '42',
              color: 'Negro',
              stock: 50,
              minStock: 5,
            } as any,
          ],
        } as any,
      };

      mockQueryBuilder.getManyAndCount.mockResolvedValue([[mockProduct], 1]);

      const result = await service.findPosProducts({ page: 1, limit: 10 });

      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe('prod-1');
      expect(result.data[0].isPublished).toBe(false);
      expect(result.data[0].status).toBe(ProductStatus.DRAFT);
      expect(result.data[0].salePrice).toBe(89.99);
      expect(result.data[0].sku).toBe('SKU-ZAP-42');
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.deleted_at IS NULL',
      );
    });

    it('debe aplicar filtros por estado, proveedor, categoría y rango de precio', async () => {
      mockQueryBuilder.getManyAndCount.mockResolvedValue([[], 0]);

      const queryDto: GetPosProductsQueryDto = {
        status: ProductStatus.ACTIVE,
        categoryId: 5,
        supplierId: 'sup-uuid-99',
        minPrice: 20,
        maxPrice: 200,
        sortBy: 'salePrice',
        order: SortOrder.ASC,
      };

      await service.findPosProducts(queryDto);

      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.status = :status',
        { status: ProductStatus.ACTIVE },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'inventory.category_id = :categoryId',
        { categoryId: 5 },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'inventory.supplier_id = :supplierId',
        { supplierId: 'sup-uuid-99' },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.sale_price >= :minPrice',
        { minPrice: 20 },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'p.sale_price <= :maxPrice',
        { maxPrice: 200 },
      );
      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
        'p.salePrice',
        'ASC',
      );
    });
  });

  describe('findPosProductVariants', () => {
    it('debe retornar NotFoundException si el producto no existe o está soft-deleted', async () => {
      mockQueryBuilder.getOne.mockResolvedValue(null);

      await expect(
        service.findPosProductVariants('invalid-uuid'),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe estructurar la matriz de variantes ordenadas por talla/color marcando disponibilidades reales sin flags de UI', async () => {
      const mockProductWithVariants: Partial<Product> = {
        id: 'prod-variants-1',
        commercialName: 'Camisa Manga Larga',
        description: 'Camisa 100% Algodón',
        salePrice: 40.0,
        discount: 10,
        discountStartsAt: null,
        discountEndsAt: null,
        status: ProductStatus.ACTIVE,
        isPublished: true,
        variantConfigs: [
          {
            id: 'vc-1',
            inventoryDetailId: 'id-1',
            minStock: 2,
            inventoryDetail: {
              id: 'id-1',
              sku: 'SKU-CAM-L-AZUL',
              size: 'L',
              color: 'Azul',
              stock: 0, // 0 existencias -> available: false
              minStock: 2,
            } as any,
          } as any,
          {
            id: 'vc-2',
            inventoryDetailId: 'id-2',
            minStock: 5,
            inventoryDetail: {
              id: 'id-2',
              sku: 'SKU-CAM-M-BLANCO',
              size: 'M',
              color: 'Blanco',
              stock: 12, // 12 existencias -> available: true
              minStock: 5,
            } as any,
          } as any,
        ],
      };

      mockQueryBuilder.getOne.mockResolvedValue(mockProductWithVariants);

      const result = await service.findPosProductVariants('prod-variants-1');

      expect(result.productId).toBe('prod-variants-1');
      expect(result.commercialName).toBe('Camisa Manga Larga');
      expect(result.salePrice).toBe(40.0);
      expect(result.effectivePrice).toBe(36.0); // 40 - 10%
      expect(result.hasVariants).toBe(true);
      expect(result.totalStock).toBe(12); // 0 + 12
      expect(result.variants).toHaveLength(2);

      // Deterministic sort: 'M' comes before 'L'
      expect(result.variants[0].size).toBe('M');
      expect(result.variants[0].color).toBe('Blanco');
      expect(result.variants[0].stock).toBe(12);
      expect(result.variants[0].available).toBe(true);

      expect(result.variants[1].size).toBe('L');
      expect(result.variants[1].color).toBe('Azul');
      expect(result.variants[1].stock).toBe(0);
      expect(result.variants[1].available).toBe(false);
    });

    it('debe manejar correctamente un producto simple sin variantes', async () => {
      const mockSimpleProduct: Partial<Product> = {
        id: 'prod-simple-1',
        commercialName: 'Gorra Clásica',
        description: 'Gorra ajuste único',
        salePrice: 15.0,
        discount: null,
        status: ProductStatus.ACTIVE,
        isPublished: true,
        variantConfigs: [],
        inventory: {
          id: 'inv-gorra',
          stock: 30,
          details: [],
        } as any,
      };

      mockQueryBuilder.getOne.mockResolvedValue(mockSimpleProduct);

      const result = await service.findPosProductVariants('prod-simple-1');

      expect(result.productId).toBe('prod-simple-1');
      expect(result.hasVariants).toBe(false);
      expect(result.totalStock).toBe(30);
      expect(result.variants).toEqual([]);
    });
  });
});
