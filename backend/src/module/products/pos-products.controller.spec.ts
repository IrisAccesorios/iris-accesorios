import { Test, TestingModule } from '@nestjs/testing';
import { PosProductsController } from './pos-products.controller';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { GetPosProductsQueryDto } from './dto/get-pos-products-query.dto';
import { PosProductResponseDto } from './dto/pos-product-response.dto';
import { PosProductVariantsResponseDto } from './dto/pos-product-variants-response.dto';
import { ProductStatus } from './enums/product-status.enum';
import { ProductFilterDto } from './dto/product-filter.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { UsersService } from '../users/users.service';

describe('PosProductsController & E-commerce Non-Regression', () => {
  let posController: PosProductsController;
  let productsController: ProductsController;
  let service: ProductsService;

  const mockPosProduct: PosProductResponseDto = {
    id: 'prod-pos-uuid-1',
    sku: 'SKU-POS-001',
    commercialName: 'Camisa Formal POS (No publicada)',
    description: 'Camisa en inventario físico',
    salePrice: 45.0,
    effectivePrice: 45.0,
    status: ProductStatus.DRAFT,
    isPublished: false,
    imageUrl: null,
    category: { id: 1, nombre: 'Ropa' },
    stock: 25,
    hasVariants: false,
    variants: [],
    createdAt: new Date('2026-10-01T10:00:00.000Z'),
  };

  const mockPosProductVariants: PosProductVariantsResponseDto = {
    productId: 'prod-pos-uuid-1',
    commercialName: 'Camisa Formal POS (No publicada)',
    description: 'Camisa en inventario físico',
    salePrice: 45.0,
    effectivePrice: 45.0,
    status: ProductStatus.DRAFT,
    isPublished: false,
    hasVariants: true,
    totalStock: 25,
    variants: [
      {
        id: 'vc-1',
        inventoryDetailId: 'det-1',
        sku: 'SKU-CAM-M',
        size: 'M',
        color: 'Azul',
        stock: 25,
        minStock: 5,
        salePrice: 45.0,
        effectivePrice: 45.0,
        available: true,
      },
    ],
  };

  const mockPaginatedPosResponse = {
    data: [mockPosProduct],
    meta: {
      total: 1,
      page: 1,
      limit: 10,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  };

  const mockPaginatedEcommerceResponse = {
    data: [
      {
        id: 'prod-pub-uuid-2',
        commercialName: 'Camisa Publicada E-commerce',
        salePrice: 50.0,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      },
    ],
    meta: {
      total: 1,
      page: 1,
      limit: 10,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  };

  const mockProductsService = {
    findPosProducts: jest.fn().mockResolvedValue(mockPaginatedPosResponse),
    findPosProductVariants: jest.fn().mockResolvedValue(mockPosProductVariants),
    findPublished: jest.fn().mockResolvedValue(mockPaginatedEcommerceResponse),
  };

  const mockUsersService = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PosProductsController, ProductsController],
      providers: [
        {
          provide: ProductsService,
          useValue: mockProductsService,
        },
        {
          provide: UsersService,
          useValue: mockUsersService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    posController = module.get<PosProductsController>(PosProductsController);
    productsController = module.get<ProductsController>(ProductsController);
    service = module.get<ProductsService>(ProductsService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(posController).toBeDefined();
    expect(productsController).toBeDefined();
  });

  describe('GET /api/v1/pos/products', () => {
    it('debe retornar catálogo POS incluyendo productos NO publicados (isPublished = false)', async () => {
      const queryDto: GetPosProductsQueryDto = { page: 1, limit: 10 };
      const result = await posController.findAll(queryDto);

      expect(result).toEqual(mockPaginatedPosResponse);
      expect(result.data[0].isPublished).toBe(false);
      expect(result.data[0].status).toBe(ProductStatus.DRAFT);
      expect(service.findPosProducts).toHaveBeenCalledWith(queryDto);
    });

    it('debe enviar los filtros parametrizados al servicio POS', async () => {
      const queryDto: GetPosProductsQueryDto = {
        search: 'SKU-POS',
        status: ProductStatus.PAUSED,
        categoryId: 1,
        supplierId: 'sup-uuid-1',
        minPrice: 10,
        maxPrice: 100,
        sortBy: 'commercialName',
        page: 1,
        limit: 10,
      };

      await posController.findAll(queryDto);
      expect(service.findPosProducts).toHaveBeenCalledWith(queryDto);
    });
  });

  describe('GET /api/v1/pos/products/:productId/variants', () => {
    it('debe retornar la matriz de variantes y existencias para el modal POS', async () => {
      const result = await posController.findVariants('prod-pos-uuid-1');

      expect(result).toEqual(mockPosProductVariants);
      expect(service.findPosProductVariants).toHaveBeenCalledWith(
        'prod-pos-uuid-1',
      );
    });
  });

  describe('Prueba de No Regresión E-commerce: GET /api/v1/products', () => {
    it('debe continuar exigiendo status = ACTIVE para el catálogo público e-commerce', async () => {
      const filterDto: ProductFilterDto = { page: 1, limit: 10 };
      const result = await productsController.findAll(filterDto);

      expect(service.findPublished).toHaveBeenCalledWith(filterDto);
      expect(result).toEqual(mockPaginatedEcommerceResponse);
      expect(result.data[0].isPublished).toBe(true);
      expect(result.data[0].status).toBe(ProductStatus.ACTIVE);
    });
  });
});
