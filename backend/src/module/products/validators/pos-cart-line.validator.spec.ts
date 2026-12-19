import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  UnprocessableEntityException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  PosCartLineValidator,
  PosCartLineInput,
} from './pos-cart-line.validator';
import { Product } from '../entities/product.entity';
import { ProductStatus } from '../enums/product-status.enum';

describe('PosCartLineValidator', () => {
  let validator: PosCartLineValidator;
  let productRepository: Repository<Product>;

  const mockQueryBuilder = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn(),
    getMany: jest.fn(),
  };

  const mockProductRepository = {
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PosCartLineValidator,
        {
          provide: getRepositoryToken(Product),
          useValue: mockProductRepository,
        },
      ],
    }).compile();

    validator = module.get<PosCartLineValidator>(PosCartLineValidator);
    productRepository = module.get<Repository<Product>>(
      getRepositoryToken(Product),
    );
    jest.clearAllMocks();
    mockProductRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);
  });

  it('debe rechazar cantidad menor a 1 con UnprocessableEntityException (422)', async () => {
    const lines: PosCartLineInput[] = [
      { productId: 'prod-uuid-1', quantity: 0 },
    ];
    await expect(validator.validateLines(lines)).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('debe rechazar cantidades fraccionarias en unidades discretas con UnprocessableEntityException (422)', async () => {
    const lines: PosCartLineInput[] = [
      { productId: 'prod-uuid-1', quantity: 2.5 },
    ];
    await expect(validator.validateLines(lines)).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('debe lanzar NotFoundException (404) cuando el producto no existe o está soft-deleted', async () => {
    mockQueryBuilder.getMany.mockResolvedValue([]);
    const lines: PosCartLineInput[] = [
      { productId: 'non-existent-uuid', quantity: 1 },
    ];
    await expect(validator.validateLines(lines)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('debe rechazar productos en estado DISCONTINUED con UnprocessableEntityException (422)', async () => {
    const mockDiscontinuedProduct: Partial<Product> = {
      id: 'prod-discontinued',
      commercialName: 'Producto Obsoleto',
      status: ProductStatus.DISCONTINUED,
      deletedAt: null,
    };
    mockQueryBuilder.getMany.mockResolvedValue([mockDiscontinuedProduct]);

    const lines: PosCartLineInput[] = [
      { productId: 'prod-discontinued', quantity: 1 },
    ];
    await expect(validator.validateLines(lines)).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('debe rechazar variantes que no pertenecen al producto con UnprocessableEntityException (422)', async () => {
    const mockProduct: Partial<Product> = {
      id: 'prod-1',
      commercialName: 'Camisa Polo',
      status: ProductStatus.ACTIVE,
      salePrice: 30.0,
      variantConfigs: [
        { id: 'vc-valid', inventoryDetailId: 'det-valid' } as any,
      ],
    };
    mockQueryBuilder.getMany.mockResolvedValue([mockProduct]);

    const lines: PosCartLineInput[] = [
      { productId: 'prod-1', variantId: 'vc-invalid', quantity: 1 },
    ];
    await expect(validator.validateLines(lines)).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('debe rechazar líneas con stock 0 con ConflictException (409)', async () => {
    const mockProduct: Partial<Product> = {
      id: 'prod-out',
      commercialName: 'Zapato Agotado',
      status: ProductStatus.ACTIVE,
      salePrice: 50.0,
      variantConfigs: [
        {
          id: 'vc-out',
          inventoryDetailId: 'det-out',
          inventoryDetail: { id: 'det-out', sku: 'SKU-OUT', stock: 0 } as any,
        } as any,
      ],
    };
    mockQueryBuilder.getMany.mockResolvedValue([mockProduct]);

    const lines: PosCartLineInput[] = [
      { productId: 'prod-out', variantId: 'vc-out', quantity: 1 },
    ];
    await expect(validator.validateLines(lines)).rejects.toThrow(
      ConflictException,
    );
  });

  it('debe consolidar cantidades de variantes duplicadas en el payload antes de validar stock (409 si supera disponible)', async () => {
    const mockProduct: Partial<Product> = {
      id: 'prod-dup',
      commercialName: 'Pantalón Jeans',
      status: ProductStatus.ACTIVE,
      salePrice: 40.0,
      variantConfigs: [
        {
          id: 'vc-jean-m',
          inventoryDetailId: 'det-jean-m',
          inventoryDetail: {
            id: 'det-jean-m',
            sku: 'SKU-JEAN-M',
            stock: 5,
          } as any,
        } as any,
      ],
    };
    mockQueryBuilder.getMany.mockResolvedValue([mockProduct]);

    // 2 líneas de 3 unidades = 6 solicitadas vs 5 en stock
    const lines: PosCartLineInput[] = [
      { productId: 'prod-dup', variantId: 'vc-jean-m', quantity: 3 },
      { productId: 'prod-dup', variantId: 'vc-jean-m', quantity: 3 },
    ];

    await expect(validator.validateLines(lines)).rejects.toThrow(
      ConflictException,
    );
  });

  it('debe validar con éxito casos de frontera donde quantity === stock', async () => {
    const mockProduct: Partial<Product> = {
      id: 'prod-exact',
      commercialName: 'Chaqueta',
      status: ProductStatus.ACTIVE,
      salePrice: 80.0,
      variantConfigs: [
        {
          id: 'vc-exact',
          inventoryDetailId: 'det-exact',
          inventoryDetail: {
            id: 'det-exact',
            sku: 'SKU-CHAQ-L',
            stock: 10,
          } as any,
        } as any,
      ],
    };
    mockQueryBuilder.getMany.mockResolvedValue([mockProduct]);

    const lines: PosCartLineInput[] = [
      { productId: 'prod-exact', variantId: 'vc-exact', quantity: 10 },
    ];

    const result = await validator.validateLines(lines);
    expect(result.isValid).toBe(true);
    expect(result.validatedLines).toHaveLength(1);
    expect(result.validatedLines[0].quantity).toBe(10);
    expect(result.validatedLines[0].subtotal).toBe(800.0);
  });
});
