import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { EcommerceProductsController } from './ecommerce-products.controller';
import { ProductsService } from './products.service';
import {
  PublicProductResponseDto,
  PublicProductDetailResponseDto,
} from './dto/public-product-response.dto';
import {
  PublicProductFilterDto,
  PublicAvailability,
  PublicGender,
} from './dto/public-product-filter.dto';
import { RelatedProductsQueryDto } from './dto/related-products-query.dto';

describe('EcommerceProductsController', () => {
  let controller: EcommerceProductsController;
  let service: ProductsService;

  const mockPublicProduct: PublicProductResponseDto = {
    id: 'prod-uuid-1',
    commercialName: 'Tenis Deportivos',
    description: 'Tenis ligeros',
    brand: 'Nike',
    gender: 'MEN',
    salePrice: '99.99',
    effectivePrice: '89.99',
    finalPrice: '89.99',
    discount: { percentage: 10, isActive: true },
    discountStartsAt: null,
    discountEndsAt: null,
    stockTotal: 10,
    availability: 'IN_STOCK',
    primaryImage: 'http://localhost:3000/uploads/products/img1.webp',
    availableSizes: ['M'],
    images: ['http://localhost:3000/uploads/products/img1.webp'],
    tags: ['deporte'],
    category: {
      id: 1,
      name: 'Calzado',
      slug: 'calzado',
      publishedProductsCount: 1,
      description: null,
    },
    inStock: true,
    isPublished: true,
    publishedAt: '2026-08-15T12:00:00.000Z',
    variants: [],
  };

  const mockPublicDetailProduct: PublicProductDetailResponseDto = {
    id: 'prod-uuid-1',
    commercialName: 'Tenis Deportivos',
    description: 'Tenis ligeros',
    brand: 'Nike',
    gender: 'MEN',
    salePrice: '99.99',
    effectivePrice: '89.99',
    discount: { percentage: 10, isActive: true },
    stockTotal: 10,
    availability: 'IN_STOCK',
    images: [
      {
        url: 'http://localhost:3000/uploads/products/img1.webp',
        isPrimary: true,
      },
    ],
    variants: [
      {
        id: 'var-cfg-uuid-1',
        sku: 'SKU-TENIS-NEGRO-42',
        size: 'M',
        color: 'Negro',
        stock: 10,
        available: true,
      },
    ],
    tags: ['deporte'],
    category: {
      id: 1,
      name: 'Calzado',
      slug: 'calzado',
      publishedProductsCount: 1,
      description: null,
    },
  };

  const mockPaginatedResponse = {
    data: [mockPublicProduct],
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
    findEcommerceProducts: jest.fn().mockResolvedValue(mockPaginatedResponse),
    findEcommerceProductById: jest
      .fn()
      .mockResolvedValue(mockPublicDetailProduct),
    findRelatedProducts: jest.fn().mockResolvedValue([mockPublicProduct]),
    getEcommerceFilterOptions: jest.fn().mockResolvedValue({
      groups: [
        {
          key: 'brand',
          label: 'Marca',
          order: 1,
          enabled: true,
          values: [{ code: 'Nike', label: 'Nike' }],
        },
        {
          key: 'color',
          label: 'Color',
          order: 2,
          enabled: true,
          values: [{ code: '#FF0000', label: '#FF0000' }],
        },
        {
          key: 'price',
          label: 'Precio',
          order: 3,
          enabled: true,
          values: [],
          minPrice: 10,
          maxPrice: 100,
        },
      ],
      data: [],
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EcommerceProductsController],
      providers: [
        {
          provide: ProductsService,
          useValue: mockProductsService,
        },
      ],
    }).compile();

    controller = module.get<EcommerceProductsController>(
      EcommerceProductsController,
    );
    service = module.get<ProductsService>(ProductsService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('findAll should return paginated public products with default filters', async () => {
    const filterDto: PublicProductFilterDto = { page: 1, limit: 10 };
    const result = await controller.findAll(filterDto);
    expect(result).toEqual(mockPaginatedResponse);
    expect(service.findEcommerceProducts).toHaveBeenCalledWith(filterDto);
  });

  it('findAll should pass combined v1.2 filters to service', async () => {
    const filterDto: PublicProductFilterDto = {
      search: 'camisa',
      categoryId: 3,
      brand: 'Nike',
      gender: PublicGender.MEN,
      size: 'M',
      minPrice: 20,
      maxPrice: 80,
      availability: PublicAvailability.IN_STOCK,
      hasDiscount: true,
      page: 1,
      limit: 10,
    };

    const result = await controller.findAll(filterDto);
    expect(result).toEqual(mockPaginatedResponse);
    expect(service.findEcommerceProducts).toHaveBeenCalledWith(filterDto);
  });

  it('findAll should pass multi-value filters and propagate validation exceptions', async () => {
    const multiFilterDto: PublicProductFilterDto = {
      brands: ['Nike', 'Adidas'],
      colors: ['Negro', 'Blanco'],
      sizes: ['M', 'L'],
      page: 1,
      limit: 10,
    };
    const result = await controller.findAll(multiFilterDto);
    expect(result).toEqual(mockPaginatedResponse);
    expect(service.findEcommerceProducts).toHaveBeenCalledWith(multiFilterDto);

    (service.findEcommerceProducts as jest.Mock).mockRejectedValueOnce(
      new BadRequestException({
        code: 'INVALID_PRICE_RANGE',
        message: 'minPrice no puede ser mayor que maxPrice',
      }),
    );
    await expect(
      controller.findAll({ minPrice: 100, maxPrice: 50 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('findOne should return single public detail product', async () => {
    const result = await controller.findOne('prod-uuid-1');
    expect(result).toEqual({ data: mockPublicDetailProduct });
    expect(service.findEcommerceProductById).toHaveBeenCalledWith(
      'prod-uuid-1',
    );
  });

  it('findRelated should return array of related public product cards', async () => {
    const queryDto: RelatedProductsQueryDto = { limit: 4 };
    const result = await controller.findRelated('prod-uuid-1', queryDto);
    expect(result).toEqual([mockPublicProduct]);
    expect(service.findRelatedProducts).toHaveBeenCalledWith(
      'prod-uuid-1',
      queryDto,
    );
  });

  it('getFilterOptions should return uniform filter groups from service', async () => {
    const query = { catalogContext: 'a', search: 'zapato', categoryId: 2 };
    const result = await controller.getFilterOptions(query);
    expect(result.groups).toHaveLength(3);
    expect(result.groups[0].key).toBe('brand');
    expect(result.groups[1].key).toBe('color');
    expect(result.groups[2].key).toBe('price');
    expect(service.getEcommerceFilterOptions).toHaveBeenCalledWith(query);
  });

  it('FIX-IRIS-VARIANTS: getFilterOptions debe declararse antes de findOne (:id) y responder opciones reales para catálogo B', async () => {
    const methods = Object.getOwnPropertyNames(
      EcommerceProductsController.prototype,
    );
    expect(methods.indexOf('getFilterOptions')).toBeGreaterThan(-1);
    expect(methods.indexOf('findOne')).toBeGreaterThan(-1);
    expect(methods.indexOf('getFilterOptions')).toBeLessThan(
      methods.indexOf('findOne'),
    );

    (service.getEcommerceFilterOptions as jest.Mock).mockResolvedValueOnce({
      groups: [
        {
          key: 'material',
          label: 'Material',
          order: 1,
          enabled: true,
          values: [{ code: 'Oro', label: 'Oro' }],
        },
        {
          key: 'color_base',
          label: 'Color Base',
          order: 2,
          enabled: true,
          values: [{ code: 'Dorado', label: 'Dorado' }],
        },
        {
          key: 'color_detail',
          label: 'Color Detalle',
          order: 3,
          enabled: true,
          values: [{ code: 'Rojo', label: 'Rojo' }],
        },
      ],
      data: [],
    });

    const result = await controller.getFilterOptions({ catalogContext: 'b' });
    expect(result.groups.every((g) => g.enabled === true)).toBe(true);
    expect(result.groups[0].values).toEqual([{ code: 'Oro', label: 'Oro' }]);
  });

  it('HTTP GET /api/v1/ecommerce/products/filter-options responde 200 y no cae en :id (400 uuid expected)', async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [EcommerceProductsController],
      providers: [{ provide: ProductsService, useValue: mockProductsService }],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    try {
      jest.clearAllMocks();
      const res = await request(app.getHttpServer())
        .get('/api/v1/ecommerce/products/filter-options?catalogContext=b')
        .expect(200);

      expect(res.body.groups).toBeDefined();
      expect(
        mockProductsService.findEcommerceProductById,
      ).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
