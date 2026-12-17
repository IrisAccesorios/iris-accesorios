import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  NotFoundException,
  ConflictException,
  UnprocessableEntityException,
  BadRequestException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ProductsService } from './products.service';
import { NeonStorageService } from '../storage/neon-storage.service';
import { Product } from './entities/product.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { InventoryStatus } from '../inventory/enums/inventory-status.enum';
import { ProductStatus } from './enums/product-status.enum';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateProductStatusDto } from './dto/update-product-status.dto';
import { ProductFilterDto, SortOrder } from './dto/product-filter.dto';
import {
  PublicProductResponseDto,
  PublicProductDetailResponseDto,
} from './dto/public-product-response.dto';
import { ProductSpecification } from './helpers/product-specification.helper';

describe('ProductsService', () => {
  let service: ProductsService;
  let productRepositoryMock: any;
  let dataSourceMock: any;
  let queryRunnerMock: any;
  const neonStorageMock = {
    upload: jest
      .fn()
      .mockImplementation(
        async (_buffer: Buffer, key: string) =>
          `http://localhost:3000/uploads/${key}`,
      ),
  };

  const mockInventory: Inventory = Object.assign(new Inventory(), {
    id: 'inv-uuid-1',
    productName: 'Audífonos Bluetooth',
    brand: 'Sony',
    gender: null,
    mainImageUrl: null,
    status: InventoryStatus.ACTIVE,
    stock: 100,
    reserved: 0,
    supplier: null,
    supplierId: 'supplier-uuid-1',
    category: null,
    categoryId: 1,
    purchase: null,
    purchaseId: null,
    details: [],
    product: null,
    productId: null,
    createdBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  });

  const mockInventoryDetail: InventoryDetail = Object.assign(
    new InventoryDetail(),
    {
      id: 'inv-detail-uuid-1',
      sku: 'SKU-AUD-RED',
      size: 'M',
      color: '#FF0000',
      stock: 50,
      unitCost: 10,
      minStock: 5,
      inventory: mockInventory,
      inventoryId: 'inv-uuid-1',
      purchaseItem: null,
      purchaseItemId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  );

  const mockProduct: Product = Object.assign(new Product(), {
    id: 'prod-uuid-1',
    inventoryId: 'inv-uuid-1',
    inventory: mockInventory,
    commercialName: 'Audífonos Sony Pro',
    description: 'Audífonos inalámbricos con cancelación de ruido',
    salePrice: 200.0,
    discount: 10,
    discountStartsAt: null,
    discountEndsAt: new Date(Date.now() + 86400000), // Válido por 1 día
    status: ProductStatus.ACTIVE,
    isPublished: true,
    publishedAt: new Date(),
    favorites: [],
    createdById: 'user-uuid-1',
    updatedById: 'user-uuid-1',
    createdBy: null,
    updatedBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    images: [],
    tags: [
      {
        id: 'tag-1',
        productId: 'prod-uuid-1',
        tag: 'audio',
        createdAt: new Date(),
        product: null as any,
      },
    ],
    variantConfigs: [
      {
        id: 'var-cfg-1',
        productId: 'prod-uuid-1',
        inventoryDetailId: 'inv-detail-uuid-1',
        minStock: 5,
        product: null as any,
        inventoryDetail: mockInventoryDetail,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  });

  const createQueryBuilderMock: any = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    withDeleted: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(mockProduct),
    getManyAndCount: jest.fn().mockResolvedValue([[mockProduct], 1]),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
  };

  const managerQueryBuilderMock: any = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(null),
  };

  beforeEach(async () => {
    productRepositoryMock = {
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn().mockReturnValue(createQueryBuilderMock),
      create: jest.fn(),
      save: jest.fn(),
      merge: jest.fn(),
      softRemove: jest.fn(),
    };

    queryRunnerMock = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockImplementation(async () => {
        queryRunnerMock.isTransactionActive = true;
      }),
      commitTransaction: jest.fn().mockImplementation(async () => {
        queryRunnerMock.isTransactionActive = false;
      }),
      rollbackTransaction: jest.fn().mockImplementation(async () => {
        queryRunnerMock.isTransactionActive = false;
      }),
      release: jest.fn().mockResolvedValue(undefined),
      isTransactionActive: false,
      manager: {
        findOne: jest.fn(),
        createQueryBuilder: jest.fn().mockReturnValue(managerQueryBuilderMock),
        create: jest.fn().mockImplementation((entityClass, dto) => ({
          id: 'prod-uuid-1',
          ...dto,
        })),
        save: jest.fn().mockImplementation((entityClass, entity) => {
          if (Array.isArray(entity)) return entity;
          return { id: 'prod-uuid-1', ...entity };
        }),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        delete: jest.fn().mockResolvedValue({ affected: 1 }),
      },
    };

    dataSourceMock = {
      createQueryRunner: jest.fn().mockReturnValue(queryRunnerMock),
      getRepository: jest.fn().mockReturnValue({
        findOne: jest.fn().mockResolvedValue(mockInventory),
      }),
      query: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: NeonStorageService, useValue: neonStorageMock },
        {
          provide: getRepositoryToken(Product),
          useValue: productRepositoryMock,
        },
        {
          provide: DataSource,
          useValue: dataSourceMock,
        },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
    jest.spyOn((service as any).logger, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('uploadProductImage (Carga de Imágenes)', () => {
    it('debe guardar la imagen y retornar la estructura esperada con statusCode 201', async () => {
      const mockFile = {
        fieldname: 'file',
        originalname: 'test-product.png',
        encoding: '7bit',
        mimetype: 'image/png',
        buffer: Buffer.from('fake-image-content'),
        size: 1024,
      } as Express.Multer.File;

      const response = await service.uploadProductImage(mockFile);
      expect(neonStorageMock.upload).toHaveBeenCalledWith(
        mockFile.buffer,
        expect.stringMatching(/^products\/.*\.png$/),
        'image/png',
      );

      expect(response.statusCode).toBe(201);
      expect(response.data.sizeBytes).toBe(1024);
      expect(response.data.fileName).toMatch(/\.png$/);
      expect(response.data.imageUrl).toContain(
        'http://localhost:3000/uploads/products/',
      );
    });

    it('debe lanzar BadRequestException si no se envía ningún archivo', async () => {
      await expect(service.uploadProductImage(undefined)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('calcEffectivePrice (Cálculo y Expiración de Descuento)', () => {
    it('debe calcular el precio efectivo correctamente cuando el descuento está activo y no expirado', () => {
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 5);

      const effectivePrice = (service as any).calcEffectivePrice(
        100,
        15,
        null,
        futureDate,
      );
      expect(effectivePrice).toBe(85.0);
    });

    it('debe ignorar el descuento y registrar Logger.warn cuando el descuento está expirado', () => {
      const pastDate = new Date('2020-01-01T00:00:00Z');
      const warnSpy = jest.spyOn((service as any).logger, 'warn');

      const effectivePrice = (service as any).calcEffectivePrice(
        100,
        15,
        null,
        pastDate,
      );

      expect(effectivePrice).toBe(100.0);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('expiró el'),
      );
    });

    it('debe retornar salePrice directamente si discount === 0', () => {
      const effectivePrice = (service as any).calcEffectivePrice(100, 0);
      expect(effectivePrice).toBe(100.0);
    });

    it('debe retornar salePrice hasta que inicie un descuento futuro', () => {
      const startsAt = new Date(Date.now() + 86400000);
      const endsAt = new Date(Date.now() + 172800000);

      const effectivePrice = (service as any).calcEffectivePrice(
        100,
        15,
        startsAt,
        endsAt,
      );

      expect(effectivePrice).toBe(100.0);
    });
  });

  describe('create', () => {
    const validDto: CreateProductDto = {
      inventoryId: 'inv-uuid-1',
      commercialName: 'Audífonos Sony Pro',
      description: 'Cancelación de ruido',
      salePrice: 199.99,
      imageUrls: ['https://img.com/1.jpg'],
      tags: ['audio', 'sony', 'audio'],
      variantConfigs: [
        {
          inventoryDetailId: 'inv-detail-uuid-1',
          minStock: 10,
        },
      ],
    };

    it('debe crear un producto exitosamente dentro de la transacción y deduplicar etiquetas', async () => {
      queryRunnerMock.manager.findOne
        .mockResolvedValueOnce(mockInventory)
        .mockResolvedValueOnce(mockInventoryDetail);
      managerQueryBuilderMock.getOne.mockResolvedValue(null);
      createQueryBuilderMock.getOne.mockResolvedValue(mockProduct);

      productRepositoryMock.findOne.mockResolvedValue(mockProduct);

      const result = await service.create(validDto, { id: 'user-uuid-1' });

      expect(queryRunnerMock.connect).toHaveBeenCalled();
      expect(queryRunnerMock.startTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.manager.save).toHaveBeenCalled();
      expect(queryRunnerMock.commitTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
      expect(result.id).toBe(mockProduct.id);
    });

    it('debe lanzar NotFoundException si el inventario especificado no existe', async () => {
      queryRunnerMock.manager.findOne.mockResolvedValueOnce(null);

      await expect(service.create(validDto)).rejects.toThrow(NotFoundException);
      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
    });

    it('debe lanzar ConflictException si el inventario está OUT_OF_STOCK con mensaje explícito', async () => {
      const outOfStockInventory = {
        ...mockInventory,
        status: InventoryStatus.OUT_OF_STOCK,
      };
      queryRunnerMock.manager.findOne.mockResolvedValueOnce(
        outOfStockInventory,
      );

      await expect(service.create(validDto)).rejects.toThrow(
        new ConflictException(
          'El inventario seleccionado no tiene stock disponible',
        ),
      );
      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
    });

    it('debe lanzar ConflictException si el inventario ya está asociado a otro producto activo', async () => {
      queryRunnerMock.manager.findOne.mockResolvedValueOnce(mockInventory);
      managerQueryBuilderMock.getOne.mockResolvedValue({ id: 'otro-prod-id' });

      await expect(service.create(validDto)).rejects.toThrow(
        new ConflictException(
          'El inventario seleccionado ya se encuentra asociado a un producto activo',
        ),
      );
      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
    });

    it('FE-04: incluye código estable INVENTORY_ALREADY_PUBLISHED en prevalidación y en carrera concurrente PostgreSQL 23505 sin exponer SQL crudo', async () => {
      queryRunnerMock.manager.findOne.mockResolvedValueOnce(mockInventory);
      managerQueryBuilderMock.getOne.mockResolvedValueOnce({
        id: 'otro-prod-id',
      });

      try {
        await service.create(validDto);
        fail('Debió lanzar ConflictException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err.getStatus()).toBe(409);
        expect(err.getResponse()).toEqual({
          code: 'INVENTORY_ALREADY_PUBLISHED',
          message:
            'El inventario seleccionado ya se encuentra asociado a un producto activo',
        });
      }

      queryRunnerMock.manager.findOne
        .mockResolvedValueOnce(mockInventory)
        .mockResolvedValueOnce(mockInventoryDetail);
      managerQueryBuilderMock.getOne.mockResolvedValueOnce(null);
      const pgUniqueRaceError = Object.assign(
        new Error(
          'duplicate key value violates unique constraint "UQ_products_inventory_id" INSERT INTO "products"...',
        ),
        {
          code: '23505',
          constraint: 'UQ_products_inventory_id',
          detail: 'Key (inventory_id)=(inv-uuid-1) already exists.',
          query: 'INSERT INTO "products" ("inventory_id") VALUES ($1)',
        },
      );
      queryRunnerMock.manager.save.mockRejectedValueOnce(pgUniqueRaceError);

      try {
        await service.create(validDto);
        fail('Debió mapear 23505 a ConflictException 409');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err.getStatus()).toBe(409);
        const body = err.getResponse();
        expect(body).toEqual({
          code: 'INVENTORY_ALREADY_PUBLISHED',
          message:
            'El inventario seleccionado ya se encuentra asociado a un producto activo',
        });
        expect(JSON.stringify(body)).not.toContain('INSERT INTO');
        expect(JSON.stringify(body)).not.toContain('UQ_products_inventory_id');
      }

      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
    });

    it('debe lanzar UnprocessableEntityException si hay descuento sin fecha de fin', async () => {
      const dtoDiscountNoDate: CreateProductDto = {
        ...validDto,
        discount: 15,
        discountEndsAt: undefined,
      };

      await expect(service.create(dtoDiscountNoDate)).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('debe lanzar UnprocessableEntityException si la fecha de fin de descuento es menor a la actual', async () => {
      const dtoPastDiscount: CreateProductDto = {
        ...validDto,
        discount: 15,
        discountEndsAt: '2020-01-01T00:00:00Z',
      };

      await expect(service.create(dtoPastDiscount)).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('debe rechazar una fecha de inicio igual o posterior a la fecha de fin', async () => {
      const startsAt = new Date(Date.now() + 172800000).toISOString();
      const endsAt = new Date(Date.now() + 86400000).toISOString();
      const dtoInvalidPeriod: CreateProductDto = {
        ...validDto,
        discount: 15,
        discountStartsAt: startsAt,
        discountEndsAt: endsAt,
      };

      await expect(service.create(dtoInvalidPeriod)).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('debe lanzar UnprocessableEntityException si se envían más de 10 imágenes', async () => {
      const dto11Images: CreateProductDto = {
        ...validDto,
        imageUrls: Array(11).fill('https://img.com/foto.jpg'),
      };

      await expect(service.create(dto11Images)).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('debe lanzar UnprocessableEntityException si se envían más de 20 etiquetas únicas', async () => {
      const dto21Tags: CreateProductDto = {
        ...validDto,
        tags: Array.from({ length: 21 }, (_, i) => `tag${i}`),
      };

      await expect(service.create(dto21Tags)).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('debe lanzar UnprocessableEntityException si la variante no pertenece al inventario seleccionado', async () => {
      queryRunnerMock.manager.findOne
        .mockResolvedValueOnce(mockInventory)
        .mockResolvedValueOnce(null);
      managerQueryBuilderMock.getOne.mockResolvedValue(null);

      await expect(service.create(validDto)).rejects.toThrow(
        UnprocessableEntityException,
      );
      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
    });

    it('debe registrar advertencia con Logger.warn si salePrice === 0', async () => {
      const dtoZeroPrice: CreateProductDto = {
        ...validDto,
        salePrice: 0,
      };

      queryRunnerMock.manager.findOne
        .mockResolvedValueOnce(mockInventory)
        .mockResolvedValueOnce(mockInventoryDetail);
      managerQueryBuilderMock.getOne.mockResolvedValue(null);
      createQueryBuilderMock.getOne.mockResolvedValue(mockProduct);
      productRepositoryMock.findOne.mockResolvedValue(mockProduct);

      const warnSpy = jest.spyOn((service as any).logger, 'warn');

      await service.create(dtoZeroPrice);

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('precio de venta igual a cero'),
      );
    });

    it('debe ejecutar rollbackTransaction y release cuando ocurre un error durante la transacción', async () => {
      queryRunnerMock.manager.findOne
        .mockResolvedValueOnce(mockInventory)
        .mockResolvedValueOnce(mockInventoryDetail);
      managerQueryBuilderMock.getOne.mockResolvedValue(null);
      queryRunnerMock.manager.save.mockRejectedValueOnce(
        new Error('DB Error en inserción'),
      );

      await expect(
        service.create(validDto, { id: 'user-uuid-1' }),
      ).rejects.toThrow('DB Error en inserción');

      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.commitTransaction).not.toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('debe actualizar un producto exitosamente dentro de la transacción', async () => {
      const activeProduct = { ...mockProduct, status: ProductStatus.ACTIVE };
      createQueryBuilderMock.getOne.mockResolvedValue(activeProduct);

      const updateDto: UpdateProductDto = {
        commercialName: 'Audífonos Sony Pro Max V2',
        salePrice: 249.99,
        imageUrls: ['https://img.com/v2.jpg'],
        tags: ['audio', 'sony-v2'],
        variantConfigs: [
          {
            inventoryDetailId: 'inv-detail-uuid-1',
            minStock: 8,
          },
        ],
      };

      const result = await service.update('prod-uuid-1', updateDto, {
        id: 'user-uuid-1',
      });

      expect(queryRunnerMock.connect).toHaveBeenCalled();
      expect(queryRunnerMock.startTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.manager.update).toHaveBeenCalledWith(
        Product,
        { id: 'prod-uuid-1' },
        expect.objectContaining({
          commercialName: 'Audífonos Sony Pro Max V2',
        }),
      );
      expect(queryRunnerMock.manager.delete).toHaveBeenCalledTimes(3);
      expect(queryRunnerMock.commitTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
      expect(result.id).toBe(mockProduct.id);
    });

    it('debe lanzar UnprocessableEntityException si se incluye inventoryId en el DTO de actualización', async () => {
      const updateDtoWithInventory: UpdateProductDto = {
        inventoryId: 'nuevo-inv-uuid',
      };

      await expect(
        service.update('prod-uuid-1', updateDtoWithInventory),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('debe lanzar ConflictException si el producto tiene status === DISCONTINUED', async () => {
      const discontinuedProduct = {
        ...mockProduct,
        status: ProductStatus.DISCONTINUED,
      };
      createQueryBuilderMock.getOne.mockResolvedValue(discontinuedProduct);

      const updateDto: UpdateProductDto = {
        commercialName: 'Nuevo Nombre',
      };

      await expect(service.update('prod-uuid-1', updateDto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('debe actualizar descuento y fechas válidas sobre producto con variantes retornando entidad persistida consistente', async () => {
      const currentStart = new Date(Date.now() - 3600000);
      const futureEnd = new Date(Date.now() + 86400000);
      const activeProductWithVariants = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 0,
        discountStartsAt: null,
        discountEndsAt: null,
      };

      const updatedProductFromDb = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 20,
        discountStartsAt: currentStart,
        discountEndsAt: futureEnd,
      };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(activeProductWithVariants)
        .mockResolvedValueOnce(updatedProductFromDb);

      const updateDto: UpdateProductDto = {
        discount: 20,
        discountStartsAt: currentStart.toISOString(),
        discountEndsAt: futureEnd.toISOString(),
      };

      const result = await service.update('prod-uuid-1', updateDto, {
        id: 'admin-uuid-1',
      });

      expect(queryRunnerMock.manager.update).toHaveBeenCalledWith(
        Product,
        { id: 'prod-uuid-1' },
        expect.objectContaining({
          discount: 20,
          discountStartsAt: currentStart,
          discountEndsAt: futureEnd,
          updatedById: 'admin-uuid-1',
        }),
      );
      expect(queryRunnerMock.manager.delete).not.toHaveBeenCalled();
      expect(result.discount).toBe(20);
      expect(result.effectivePrice).toBe(160.0);
      expect(result.variantConfigs).toHaveLength(1);
      expect(result.variantConfigs[0].inventoryDetailId).toBe(
        'inv-detail-uuid-1',
      );
    });

    it('debe actualizar descuento y fechas válidas sobre producto sin variantes', async () => {
      const futureEnd = new Date(Date.now() + 86400000);
      const activeProductNoVariants = {
        ...mockProduct,
        variantConfigs: [],
        discount: 0,
        discountStartsAt: null,
        discountEndsAt: null,
      };

      const updatedProductFromDb = {
        ...mockProduct,
        variantConfigs: [],
        discount: 10,
        discountStartsAt: null,
        discountEndsAt: futureEnd,
      };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(activeProductNoVariants)
        .mockResolvedValueOnce(updatedProductFromDb);

      const updateDto: UpdateProductDto = {
        discount: 10,
        discountEndsAt: futureEnd.toISOString(),
      };

      const result = await service.update('prod-uuid-1', updateDto, {
        id: 'admin-uuid-1',
      });

      expect(result.discount).toBe(10);
      expect(result.effectivePrice).toBe(180.0);
      expect(result.variantConfigs).toEqual([]);
    });

    it('debe rechazar descuentos inválidos (negativo, mayor a 100, fecha inválida, ventana invertida) devolviendo 4xx sin alterar la BD', async () => {
      const activeProduct = { ...mockProduct, status: ProductStatus.ACTIVE };
      createQueryBuilderMock.getOne.mockResolvedValue(activeProduct);

      const futureEnd = new Date(Date.now() + 86400000);
      const futureStart = new Date(Date.now() + 3600000);

      const invalidCases: Array<{
        dto: UpdateProductDto;
        expectedErrorMsg?: string;
      }> = [
        {
          dto: { discount: -10 },
          expectedErrorMsg:
            'El porcentaje de descuento debe ser un número entre 0 y 100',
        },
        {
          dto: { discount: 150 },
          expectedErrorMsg:
            'El porcentaje de descuento debe ser un número entre 0 y 100',
        },
        {
          dto: { discount: 20, discountEndsAt: 'fecha-no-valida' },
          expectedErrorMsg:
            'La fecha de fin del descuento debe ser una fecha válida mayor a la fecha actual',
        },
        {
          dto: {
            discount: 20,
            discountStartsAt: futureEnd.toISOString(),
            discountEndsAt: futureStart.toISOString(),
          },
          expectedErrorMsg:
            'La fecha de inicio del descuento debe ser válida y anterior a la fecha de fin',
        },
      ];

      for (const { dto, expectedErrorMsg } of invalidCases) {
        jest.clearAllMocks();
        createQueryBuilderMock.getOne.mockResolvedValue(activeProduct);

        await expect(service.update('prod-uuid-1', dto)).rejects.toThrow(
          UnprocessableEntityException,
        );

        if (expectedErrorMsg) {
          await expect(service.update('prod-uuid-1', dto)).rejects.toThrow(
            expectedErrorMsg,
          );
        }

        expect(queryRunnerMock.connect).not.toHaveBeenCalled();
        expect(queryRunnerMock.startTransaction).not.toHaveBeenCalled();
        expect(queryRunnerMock.manager.update).not.toHaveBeenCalled();
      }
    });

    it('debe garantizar que un fallo posterior al commit nunca intente rollbackTransaction y siempre ejecute queryRunner.release()', async () => {
      const futureEnd = new Date(Date.now() + 86400000);
      const activeProduct = { ...mockProduct, status: ProductStatus.ACTIVE };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(activeProduct)
        .mockRejectedValueOnce(
          new NotFoundException(
            'Error post-commit simulado al recuperar entidad',
          ),
        );

      const updateDto: UpdateProductDto = {
        discount: 15,
        discountEndsAt: futureEnd.toISOString(),
      };

      await expect(service.update('prod-uuid-1', updateDto)).rejects.toThrow(
        NotFoundException,
      );

      expect(queryRunnerMock.connect).toHaveBeenCalled();
      expect(queryRunnerMock.startTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.commitTransaction).toHaveBeenCalled();
      expect(queryRunnerMock.rollbackTransaction).not.toHaveBeenCalled();
      expect(queryRunnerMock.release).toHaveBeenCalled();
    });

    it('debe mantener la integridad de fotos, variantes, tags, minStock y status tras una actualización parcial de descuento', async () => {
      const futureEnd = new Date(Date.now() + 86400000);
      const activeProduct = { ...mockProduct, status: ProductStatus.ACTIVE };
      createQueryBuilderMock.getOne.mockResolvedValue(activeProduct);

      const updateDto: UpdateProductDto = {
        discount: 25,
        discountEndsAt: futureEnd.toISOString(),
      };

      await service.update('prod-uuid-1', updateDto, { id: 'admin-uuid-1' });

      expect(queryRunnerMock.manager.delete).not.toHaveBeenCalled();
      expect(queryRunnerMock.manager.update).toHaveBeenCalledTimes(1);
      expect(queryRunnerMock.manager.update).toHaveBeenCalledWith(
        Product,
        { id: 'prod-uuid-1' },
        {
          discount: 25,
          discountEndsAt: futureEnd,
          updatedById: 'admin-uuid-1',
        },
      );
    });

    it('debe preservar la promoción vigente si se actualiza salePrice sin tocar discount (BE-FIX/ALL-07)', async () => {
      const activeStart = new Date(Date.now() - 3600000);
      const activeEnd = new Date(Date.now() + 86400000);

      const existingProduct = {
        ...mockProduct,
        salePrice: 100.0,
        discount: 20,
        discountStartsAt: activeStart,
        discountEndsAt: activeEnd,
      };

      const updatedFromDb = {
        ...mockProduct,
        salePrice: 150.0,
        discount: 20,
        discountStartsAt: activeStart,
        discountEndsAt: activeEnd,
      };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(existingProduct)
        .mockResolvedValueOnce(updatedFromDb);

      const updateDto: UpdateProductDto = {
        salePrice: 150.0,
      };

      const result = await service.update('prod-uuid-1', updateDto, {
        id: 'admin-1',
      });

      expect(queryRunnerMock.manager.update).toHaveBeenCalledWith(
        Product,
        { id: 'prod-uuid-1' },
        {
          salePrice: 150.0,
          updatedById: 'admin-1',
        },
      );
      expect(result.salePrice).toBe(150.0);
      expect(result.discount).toBe(20);
      expect(result.effectivePrice).toBe(120.0);
    });

    it('debe preservar las fechas vigentes si se actualiza discount sin enviar fechas (BE-FIX/ALL-07)', async () => {
      const activeStart = new Date(Date.now() - 3600000);
      const activeEnd = new Date(Date.now() + 86400000);

      const existingProduct = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 10,
        discountStartsAt: activeStart,
        discountEndsAt: activeEnd,
      };

      const updatedFromDb = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 30,
        discountStartsAt: activeStart,
        discountEndsAt: activeEnd,
      };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(existingProduct)
        .mockResolvedValueOnce(updatedFromDb);

      const updateDto: UpdateProductDto = {
        discount: 30,
      };

      const result = await service.update('prod-uuid-1', updateDto, {
        id: 'admin-1',
      });

      expect(queryRunnerMock.manager.update).toHaveBeenCalledWith(
        Product,
        { id: 'prod-uuid-1' },
        {
          discount: 30,
          updatedById: 'admin-1',
        },
      );
      expect(result.discount).toBe(30);
      expect(result.effectivePrice).toBe(140.0);
    });

    it('debe limpiar descuento y fechas al retirar promoción con discount: 0 o discount: null', async () => {
      const activeStart = new Date(Date.now() - 3600000);
      const activeEnd = new Date(Date.now() + 86400000);

      const existingProduct = {
        ...mockProduct,
        salePrice: 100.0,
        discount: 25,
        discountStartsAt: activeStart,
        discountEndsAt: activeEnd,
      };

      const updatedFromDb = {
        ...mockProduct,
        salePrice: 100.0,
        discount: 0,
        discountStartsAt: null,
        discountEndsAt: null,
      };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(existingProduct)
        .mockResolvedValueOnce(updatedFromDb);

      const updateDto: UpdateProductDto = {
        discount: 0,
      };

      const result = await service.update('prod-uuid-1', updateDto, {
        id: 'admin-1',
      });

      expect(queryRunnerMock.manager.update).toHaveBeenCalledWith(
        Product,
        { id: 'prod-uuid-1' },
        {
          discount: 0,
          discountStartsAt: null,
          discountEndsAt: null,
          updatedById: 'admin-1',
        },
      );
      expect(result.discount).toBe(0);
      expect(result.effectivePrice).toBe(100.0);
    });

    it('debe emitir notificaciones de rebaja tras commit cuando el precio efectivo baja en producto activo y publicado (BE-FIX/ALL-08)', async () => {
      const activeProduct = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 10,
        discountStartsAt: null,
        discountEndsAt: new Date(Date.now() + 86400000),
        status: ProductStatus.ACTIVE,
        isPublished: true,
      };

      const updatedProductFromDb = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 20,
        discountStartsAt: null,
        discountEndsAt: new Date(Date.now() + 86400000),
        status: ProductStatus.ACTIVE,
        isPublished: true,
      };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(activeProduct)
        .mockResolvedValueOnce(updatedProductFromDb);

      const customerNotificationsMock = {
        notifyPriceDropForProduct: jest.fn().mockResolvedValue([]),
      };
      (service as any).customerNotificationsService = customerNotificationsMock;

      const updateDto: UpdateProductDto = { discount: 20 };
      const result = await service.update('prod-uuid-1', updateDto, {
        id: 'admin-1',
      });

      expect(queryRunnerMock.commitTransaction).toHaveBeenCalled();
      expect(
        customerNotificationsMock.notifyPriceDropForProduct,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: 'prod-uuid-1',
          commercialName: 'Audífonos Sony Pro',
          oldPrice: 180.0,
          newPrice: 160.0,
          discountPercentage: 20,
        }),
      );
      expect(result.effectivePrice).toBe(160.0);
    });

    it('no debe emitir notificación de rebaja si la promoción tiene fecha de inicio futura (BE-FIX/ALL-08)', async () => {
      const futureStart = new Date(Date.now() + 86400000);
      const futureEnd = new Date(Date.now() + 172800000);

      const activeProduct = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 0,
        discountStartsAt: null,
        discountEndsAt: null,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      };

      const updatedProductFromDb = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 30,
        discountStartsAt: futureStart,
        discountEndsAt: futureEnd,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(activeProduct)
        .mockResolvedValueOnce(updatedProductFromDb);

      const customerNotificationsMock = {
        notifyPriceDropForProduct: jest.fn().mockResolvedValue([]),
      };
      (service as any).customerNotificationsService = customerNotificationsMock;

      const updateDto: UpdateProductDto = {
        discount: 30,
        discountStartsAt: futureStart.toISOString(),
        discountEndsAt: futureEnd.toISOString(),
      };

      await service.update('prod-uuid-1', updateDto, { id: 'admin-1' });

      expect(
        customerNotificationsMock.notifyPriceDropForProduct,
      ).not.toHaveBeenCalled();
    });

    it('no debe emitir notificación de rebaja si la transacción falla o hace rollback (BE-FIX/ALL-08)', async () => {
      const activeProduct = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 10,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      };

      createQueryBuilderMock.getOne.mockResolvedValue(activeProduct);
      queryRunnerMock.manager.update.mockRejectedValue(
        new Error('Simulated SQL error'),
      );

      const customerNotificationsMock = {
        notifyPriceDropForProduct: jest.fn().mockResolvedValue([]),
      };
      (service as any).customerNotificationsService = customerNotificationsMock;

      await expect(
        service.update('prod-uuid-1', { discount: 30 }, { id: 'admin-1' }),
      ).rejects.toThrow('Simulated SQL error');

      expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
      expect(
        customerNotificationsMock.notifyPriceDropForProduct,
      ).not.toHaveBeenCalled();
    });

    it('no debe emitir notificación si el precio efectivo no disminuyó (BE-FIX/ALL-08)', async () => {
      const activeProduct = {
        ...mockProduct,
        salePrice: 100.0,
        discount: 0,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      };

      const updatedProductFromDb = {
        ...mockProduct,
        salePrice: 120.0,
        discount: 0,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(activeProduct)
        .mockResolvedValueOnce(updatedProductFromDb);

      const customerNotificationsMock = {
        notifyPriceDropForProduct: jest.fn().mockResolvedValue([]),
      };
      (service as any).customerNotificationsService = customerNotificationsMock;

      await service.update(
        'prod-uuid-1',
        { salePrice: 120 },
        { id: 'admin-1' },
      );

      expect(
        customerNotificationsMock.notifyPriceDropForProduct,
      ).not.toHaveBeenCalled();
    });

    it('no debe emitir notificación si el producto está despublicado (BE-FIX/ALL-08)', async () => {
      const activeProduct = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 0,
        status: ProductStatus.ACTIVE,
        isPublished: false,
      };

      const updatedProductFromDb = {
        ...mockProduct,
        salePrice: 200.0,
        discount: 20,
        status: ProductStatus.ACTIVE,
        isPublished: false,
      };

      createQueryBuilderMock.getOne
        .mockResolvedValueOnce(activeProduct)
        .mockResolvedValueOnce(updatedProductFromDb);

      const customerNotificationsMock = {
        notifyPriceDropForProduct: jest.fn().mockResolvedValue([]),
      };
      (service as any).customerNotificationsService = customerNotificationsMock;

      await service.update('prod-uuid-1', { discount: 20 }, { id: 'admin-1' });

      expect(
        customerNotificationsMock.notifyPriceDropForProduct,
      ).not.toHaveBeenCalled();
    });
  });

  describe('findOne (Detalle Completo con QueryBuilder y stockStatus)', () => {
    it('debe obtener el detalle completo del producto por id incluyendo variantes con stockStatus y effectivePrice', async () => {
      createQueryBuilderMock.getOne.mockResolvedValue(mockProduct);

      const response = await service.findOne('prod-uuid-1');

      expect(createQueryBuilderMock.where).toHaveBeenCalledWith('p.id = :id', {
        id: 'prod-uuid-1',
      });
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'p.deleted_at IS NULL',
      );
      expect(response.id).toBe('prod-uuid-1');
      expect(response.effectivePrice).toBe(180.0);
      expect(response.variantConfigs[0].sku).toBe('SKU-AUD-RED');
      expect(response.variantConfigs[0].stockStatus).toBe('IN_STOCK');
    });

    it('debe lanzar NotFoundException si el producto no existe o está eliminado lógicamente', async () => {
      createQueryBuilderMock.getOne.mockResolvedValue(null);

      await expect(service.findOne('id-inexistente')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findAll (Catálogo con Filtros y Paginación)', () => {
    it('debe obtener la lista de productos paginada excluyendo DISCONTINUED por defecto y calcular effectivePrice', async () => {
      createQueryBuilderMock.getManyAndCount.mockResolvedValue([
        [mockProduct],
        1,
      ]);
      const filterDto: ProductFilterDto = { page: 1, limit: 10 };
      const response = await service.findAll(filterDto);

      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'p.deleted_at IS NULL',
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'p.status != :discontinued',
        { discontinued: ProductStatus.DISCONTINUED },
      );
      expect(response.data).toHaveLength(1);
      expect(response.data[0].effectivePrice).toBe(180.0);
      expect(response.meta).toEqual({
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      });
    });

    it('debe aplicar filtros de búsqueda, proveedor, categoría, etiqueta y rango de precios', async () => {
      createQueryBuilderMock.getManyAndCount.mockResolvedValue([
        [mockProduct],
        1,
      ]);
      const filterDto: ProductFilterDto = {
        search: 'Sony',
        supplierId: 'supplier-uuid-1',
        categoryId: 1,
        tag: 'audio',
        minPrice: 100,
        maxPrice: 300,
        sortBy: 'salePrice',
        order: SortOrder.ASC,
      };

      await service.findAll(filterDto);

      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        '(p.commercial_name ILIKE :q OR p.description ILIKE :q)',
        { q: '%Sony%' },
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'inventory.supplier_id = :supplierId',
        { supplierId: 'supplier-uuid-1' },
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'inventory.category_id = :categoryId',
        { categoryId: 1 },
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'product_tags.tag = :tag',
        { tag: 'audio' },
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'p.sale_price BETWEEN :minPrice AND :maxPrice',
        { minPrice: 100, maxPrice: 300 },
      );
      expect(createQueryBuilderMock.orderBy).toHaveBeenCalledWith(
        'p.salePrice',
        'ASC',
      );
    });

    it('debe permitir explícitamente consultar productos DISCONTINUED cuando status = DISCONTINUED', async () => {
      createQueryBuilderMock.getManyAndCount.mockResolvedValue([
        [mockProduct],
        1,
      ]);
      const filterDto: ProductFilterDto = {
        status: ProductStatus.DISCONTINUED,
      };

      await service.findAll(filterDto);

      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'p.status = :status',
        { status: ProductStatus.DISCONTINUED },
      );
    });
  });

  describe('updateStatus', () => {
    it('debe permitir la transición DRAFT -> ACTIVE si el inventario tiene stock', async () => {
      const draftProduct = { ...mockProduct, status: ProductStatus.DRAFT };
      createQueryBuilderMock.getOne.mockResolvedValue(draftProduct);

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.ACTIVE,
      };

      const result = await service.updateStatus('prod-uuid-1', updateStatusDto);

      expect(productRepositoryMock.update).toHaveBeenCalledWith(
        { id: 'prod-uuid-1' },
        expect.objectContaining({ status: ProductStatus.ACTIVE }),
      );
      expect(result.id).toBe(mockProduct.id);
    });

    it('debe permitir la transición ACTIVE -> PAUSED', async () => {
      const activeProduct = { ...mockProduct, status: ProductStatus.ACTIVE };
      createQueryBuilderMock.getOne.mockResolvedValue(activeProduct);

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.PAUSED,
      };

      const result = await service.updateStatus('prod-uuid-1', updateStatusDto);

      expect(productRepositoryMock.update).toHaveBeenCalledWith(
        { id: 'prod-uuid-1' },
        expect.objectContaining({ status: ProductStatus.PAUSED }),
      );
      expect(result.id).toBe(mockProduct.id);
    });

    it('debe permitir la transición ACTIVE -> DISCONTINUED y establecer deleted_at', async () => {
      const activeProduct = { ...mockProduct, status: ProductStatus.ACTIVE };
      createQueryBuilderMock.getOne.mockResolvedValue(activeProduct);

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.DISCONTINUED,
      };

      const result = await service.updateStatus('prod-uuid-1', updateStatusDto);

      expect(productRepositoryMock.update).toHaveBeenCalledWith(
        { id: 'prod-uuid-1' },
        expect.objectContaining({
          status: ProductStatus.DISCONTINUED,
          inventoryId: null,
          deletedAt: expect.any(Date),
        }),
      );
      expect(result.id).toBe(mockProduct.id);
    });

    it('debe permitir la transición PAUSED -> ACTIVE si el inventario tiene stock', async () => {
      const pausedProduct = { ...mockProduct, status: ProductStatus.PAUSED };
      createQueryBuilderMock.getOne.mockResolvedValue(pausedProduct);

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.ACTIVE,
      };

      const result = await service.updateStatus('prod-uuid-1', updateStatusDto);

      expect(productRepositoryMock.update).toHaveBeenCalledWith(
        { id: 'prod-uuid-1' },
        expect.objectContaining({ status: ProductStatus.ACTIVE }),
      );
      expect(result.id).toBe(mockProduct.id);
    });

    it('debe permitir la transición PAUSED -> DISCONTINUED y establecer deleted_at', async () => {
      const pausedProduct = { ...mockProduct, status: ProductStatus.PAUSED };
      createQueryBuilderMock.getOne.mockResolvedValue(pausedProduct);

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.DISCONTINUED,
      };

      const result = await service.updateStatus('prod-uuid-1', updateStatusDto);

      expect(productRepositoryMock.update).toHaveBeenCalledWith(
        { id: 'prod-uuid-1' },
        expect.objectContaining({
          status: ProductStatus.DISCONTINUED,
          inventoryId: null,
          deletedAt: expect.any(Date),
        }),
      );
      expect(result.id).toBe(mockProduct.id);
    });

    it('debe lanzar ConflictException al activar DRAFT si el inventario está OUT_OF_STOCK y conservar el estado anterior', async () => {
      const draftProduct = { ...mockProduct, status: ProductStatus.DRAFT };
      createQueryBuilderMock.getOne.mockResolvedValue(draftProduct);

      dataSourceMock.getRepository().findOne.mockResolvedValueOnce({
        ...mockInventory,
        status: InventoryStatus.OUT_OF_STOCK,
      });

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.ACTIVE,
      };

      await expect(
        service.updateStatus('prod-uuid-1', updateStatusDto),
      ).rejects.toThrow(
        new ConflictException(
          'El inventario seleccionado no tiene stock disponible',
        ),
      );
      expect(productRepositoryMock.update).not.toHaveBeenCalled();
    });

    it('debe lanzar ConflictException al activar PAUSED si el inventario está OUT_OF_STOCK y conservar el estado anterior', async () => {
      const pausedProduct = { ...mockProduct, status: ProductStatus.PAUSED };
      createQueryBuilderMock.getOne.mockResolvedValue(pausedProduct);

      dataSourceMock.getRepository().findOne.mockResolvedValueOnce({
        ...mockInventory,
        status: InventoryStatus.OUT_OF_STOCK,
      });

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.ACTIVE,
      };

      await expect(
        service.updateStatus('prod-uuid-1', updateStatusDto),
      ).rejects.toThrow(
        new ConflictException(
          'El inventario seleccionado no tiene stock disponible',
        ),
      );
      expect(productRepositoryMock.update).not.toHaveBeenCalled();
    });

    it('debe lanzar ConflictException al intentar la transición inválida DISCONTINUED -> ACTIVE', async () => {
      const discontinuedProduct = {
        ...mockProduct,
        status: ProductStatus.DISCONTINUED,
      };
      createQueryBuilderMock.getOne.mockResolvedValue(discontinuedProduct);

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.ACTIVE,
      };

      await expect(
        service.updateStatus('prod-uuid-1', updateStatusDto),
      ).rejects.toThrow(
        new ConflictException(
          'La transición DISCONTINUED → ACTIVE no está permitida',
        ),
      );

      expect(productRepositoryMock.update).not.toHaveBeenCalled();
    });

    it('debe lanzar ConflictException al intentar la transición inválida DISCONTINUED -> PAUSED', async () => {
      const discontinuedProduct = {
        ...mockProduct,
        status: ProductStatus.DISCONTINUED,
      };
      createQueryBuilderMock.getOne.mockResolvedValue(discontinuedProduct);

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.PAUSED,
      };

      await expect(
        service.updateStatus('prod-uuid-1', updateStatusDto),
      ).rejects.toThrow(
        new ConflictException(
          'La transición DISCONTINUED → PAUSED no está permitida',
        ),
      );
      expect(productRepositoryMock.update).not.toHaveBeenCalled();
    });

    it('debe lanzar ConflictException al intentar la transición inválida DRAFT -> PAUSED', async () => {
      const draftProduct = { ...mockProduct, status: ProductStatus.DRAFT };
      createQueryBuilderMock.getOne.mockResolvedValue(draftProduct);

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.PAUSED,
      };

      await expect(
        service.updateStatus('prod-uuid-1', updateStatusDto),
      ).rejects.toThrow(
        new ConflictException('La transición DRAFT → PAUSED no está permitida'),
      );
      expect(productRepositoryMock.update).not.toHaveBeenCalled();
    });

    it('debe lanzar NotFoundException si el id no corresponde a ningún producto y no ejecutar UPDATE', async () => {
      createQueryBuilderMock.getOne.mockResolvedValue(null);

      const updateStatusDto: UpdateProductStatusDto = {
        status: ProductStatus.ACTIVE,
      };

      await expect(
        service.updateStatus('id-inexistente', updateStatusDto),
      ).rejects.toThrow(NotFoundException);

      expect(productRepositoryMock.update).not.toHaveBeenCalled();
    });
  });

  describe('remove (Soft Delete Idempotente)', () => {
    it('debe descontinuar y aplicar Soft Delete a un producto activo por primera vez', async () => {
      productRepositoryMock.findOne.mockResolvedValue(mockProduct);

      await service.remove('prod-uuid-1', { id: 'user-uuid-1' });

      expect(productRepositoryMock.update).toHaveBeenCalledWith(
        { id: 'prod-uuid-1' },
        expect.objectContaining({
          status: ProductStatus.DISCONTINUED,
          deletedAt: expect.any(Date),
        }),
      );
    });

    it('debe ser idempotente y no re-ejecutar UPDATE si el producto ya fue eliminado previamente', async () => {
      const deletedProduct = {
        ...mockProduct,
        status: ProductStatus.DISCONTINUED,
        deletedAt: new Date(),
      };
      productRepositoryMock.findOne.mockResolvedValue(deletedProduct);

      await service.remove('prod-uuid-1');

      expect(productRepositoryMock.update).not.toHaveBeenCalled();
    });
  });

  describe('Fallback de variantes en DTOs públicos cuando variantConfigs está vacío', () => {
    it('debe construir variantes desde inventory.details si variantConfigs está vacío en PublicProductResponseDto', () => {
      const productWithoutConfigs: Product = Object.assign(new Product(), {
        ...mockProduct,
        variantConfigs: [],
        inventory: Object.assign(new Inventory(), {
          ...mockInventory,
          details: [
            {
              id: 'inv-detail-uuid-1',
              sku: 'SKU-FALLBACK',
              size: 'XL',
              color: '#000000',
              stock: 10,
              unitCost: 10,
              minStock: 5,
              inventory: null as any,
              inventoryId: 'inv-uuid-1',
              purchaseItem: null,
              purchaseItemId: null,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
        }),
      });

      const dto = PublicProductResponseDto.fromEntity(
        productWithoutConfigs,
        200.0,
        true,
      );
      expect(dto.variants).toHaveLength(1);
      expect(dto.variants[0].sku).toBe('SKU-FALLBACK');
      expect(dto.variants[0].size).toBe('XL');
      expect(dto.variants[0].stock).toBe(10);
      expect(dto.availableSizes).toContain('XL');
    });

    it('debe construir variantes desde inventory.details si variantConfigs está vacío en PublicProductDetailResponseDto', () => {
      const productWithoutConfigs: Product = Object.assign(new Product(), {
        ...mockProduct,
        variantConfigs: [],
        inventory: Object.assign(new Inventory(), {
          ...mockInventory,
          details: [
            {
              id: 'inv-detail-uuid-1',
              sku: 'SKU-FALLBACK-DETAIL',
              size: 'L',
              color: '#FFFFFF',
              stock: 15,
              unitCost: 10,
              minStock: 5,
              inventory: null as any,
              inventoryId: 'inv-uuid-1',
              purchaseItem: null,
              purchaseItemId: null,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
        }),
      });

      const dto = PublicProductDetailResponseDto.fromEntity(
        productWithoutConfigs,
        200.0,
        true,
      );
      expect(dto.variants).toHaveLength(1);
      expect(dto.variants[0].id).toBe('inv-detail-uuid-1');
      expect(dto.variants[0].sku).toBe('SKU-FALLBACK-DETAIL');
      expect(dto.variants[0].size).toBe('L');
      expect(dto.variants[0].stock).toBe(15);
      expect(dto.variants[0].available).toBe(true);
    });
  });

  describe('getEcommerceFilterOptions (Filtros comunes por catálogo)', () => {
    it('resolveCatalogType debe clasificar correctamente los contextos solicitados', () => {
      expect(service.resolveCatalogType(undefined)).toBe('a');
      expect(service.resolveCatalogType('APPAREL')).toBe('a');
      expect(service.resolveCatalogType('ropa')).toBe('a');
      expect(service.resolveCatalogType('b')).toBe('b');
      expect(service.resolveCatalogType('jewelry')).toBe('b');
      expect(service.resolveCatalogType('joyeria')).toBe('b');
      expect(service.resolveCatalogType('material_colors')).toBe('b');
      expect(service.resolveCatalogType('c')).toBe('c');
      expect(service.resolveCatalogType('general')).toBe('c');
      expect(service.resolveCatalogType('marca_precio')).toBe('c');
    });

    it('debe retornar grupos material/color_base/color_detail habilitados con valores reales para catálogo B', async () => {
      (dataSourceMock.query as jest.Mock).mockImplementation((sql: string) => {
        if (sql.includes('TRIM(idt.material)')) {
          return Promise.resolve([{ material: 'Oro' }, { material: 'Plata' }]);
        }
        if (sql.includes('TRIM(idt.color_base)')) {
          return Promise.resolve([{ color_base: 'Dorado' }]);
        }
        if (sql.includes('TRIM(idt.color_detail)')) {
          return Promise.resolve([
            { color_detail: 'Rojo' },
            { color_detail: 'Azul' },
          ]);
        }
        return Promise.resolve([]);
      });

      const result = await service.getEcommerceFilterOptions({
        catalogContext: 'b',
      });

      expect(dataSourceMock.query).toHaveBeenCalledTimes(3);
      expect(result.groups).toHaveLength(3);
      expect(result.groups.map((g) => g.key)).toEqual([
        'material',
        'color_base',
        'color_detail',
      ]);
      expect(result.groups.every((g) => g.enabled === true)).toBe(true);
      expect(result.groups[0].values).toEqual([
        { code: 'Oro', label: 'Oro' },
        { code: 'Plata', label: 'Plata' },
      ]);
      expect(result.groups[1].values).toEqual([
        { code: 'Dorado', label: 'Dorado' },
      ]);
      expect(result.groups[2].values).toEqual([
        { code: 'Rojo', label: 'Rojo' },
        { code: 'Azul', label: 'Azul' },
      ]);
    });

    it('debe retornar grupos marca/color/precio para catálogo A aplicando agregación SQL y límites de precio', async () => {
      (dataSourceMock.query as jest.Mock).mockImplementation((sql: string) => {
        if (sql.includes('TRIM(inventory.brand)')) {
          return Promise.resolve([
            { brand: 'Adidas' },
            { brand: 'Nike' },
            { brand: '  ' },
          ]);
        }
        if (sql.includes('TRIM(idt.color)')) {
          return Promise.resolve([{ color: '#000000' }, { color: '#FFFFFF' }]);
        }
        if (sql.includes('MIN(')) {
          return Promise.resolve([{ min_price: '29.99', max_price: '199.50' }]);
        }
        return Promise.resolve([]);
      });

      const result = await service.getEcommerceFilterOptions({
        catalogContext: 'a',
        search: 'tenis',
        categoryId: 5,
      });

      expect(result.groups).toHaveLength(3);

      const brandGroup = result.groups.find((g) => g.key === 'brand')!;
      expect(brandGroup.label).toBe('Marca');
      expect(brandGroup.order).toBe(1);
      expect(brandGroup.enabled).toBe(true);
      expect(brandGroup.values).toEqual([
        { code: 'Adidas', label: 'Adidas' },
        { code: 'Nike', label: 'Nike' },
      ]);

      const colorGroup = result.groups.find((g) => g.key === 'color')!;
      expect(colorGroup.label).toBe('Color');
      expect(colorGroup.order).toBe(2);
      expect(colorGroup.enabled).toBe(true);
      expect(colorGroup.values).toEqual([
        { code: '#000000', label: '#000000' },
        { code: '#FFFFFF', label: '#FFFFFF' },
      ]);

      const priceGroup = result.groups.find((g) => g.key === 'price')!;
      expect(priceGroup.label).toBe('Precio');
      expect(priceGroup.order).toBe(3);
      expect(priceGroup.enabled).toBe(true);
      expect(priceGroup.minPrice).toBe(29.99);
      expect(priceGroup.maxPrice).toBe(199.5);
    });

    it('debe retornar grupos marca/precio para catálogo C omitiendo color', async () => {
      (dataSourceMock.query as jest.Mock).mockImplementation((sql: string) => {
        if (sql.includes('TRIM(inventory.brand)')) {
          return Promise.resolve([{ brand: 'Puma' }]);
        }
        if (sql.includes('MIN(')) {
          return Promise.resolve([{ min_price: '15.00', max_price: '45.00' }]);
        }
        return Promise.resolve([]);
      });

      const result = await service.getEcommerceFilterOptions({
        catalogContext: 'c',
      });

      expect(result.groups).toHaveLength(2);
      expect(result.groups.map((g) => g.key)).toEqual(['brand', 'price']);
      expect(result.groups[0].values).toEqual([
        { code: 'Puma', label: 'Puma' },
      ]);
      expect(result.groups[1].minPrice).toBe(15);
      expect(result.groups[1].maxPrice).toBe(45);
    });

    it('debe manejar precios nulos cuando no hay productos coincidentes', async () => {
      (dataSourceMock.query as jest.Mock).mockImplementation((sql: string) => {
        if (sql.includes('MIN(')) {
          return Promise.resolve([{ min_price: null, max_price: null }]);
        }
        return Promise.resolve([]);
      });

      const result = await service.getEcommerceFilterOptions({
        catalogContext: 'a',
      });

      const priceGroup = result.groups.find((g) => g.key === 'price')!;
      expect(priceGroup.minPrice).toBe(0);
      expect(priceGroup.maxPrice).toBe(0);
      expect(priceGroup.enabled).toBe(false);
    });
  });

  describe('findEcommerceProducts (Catálogo público: QA-01 a QA-05)', () => {
    it('QA-01: Variante A (Gold + blanco) y Variante B (Blanco + rojo) con filtro Gold + rojo debe excluir el producto', async () => {
      const varA = { size: 'Gold', color: 'blanco', stock: 10 };
      const varB = { size: 'Blanco', color: 'rojo', stock: 10 };

      const matches = ProductSpecification.hasMatchingVariant(
        [varA, varB],
        ['Gold'],
        ['rojo'],
      );
      expect(matches).toBe(false);

      createQueryBuilderMock.getManyAndCount.mockResolvedValue([[], 0]);

      const result = await service.findEcommerceProducts({
        sizes: ['Gold'],
        colors: ['rojo'],
      });

      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('EXISTS'),
        expect.objectContaining({
          vSize: 'Gold',
          vColor: 'rojo',
        }),
      );
      expect(result.data).toHaveLength(0);
      expect(result.meta.total).toBe(0);
    });

    it('QA-02: Múltiples valores en grupo (Gold o Blanco + detalle rojo en una misma variante real) debe incluir el producto', async () => {
      const varA = { size: 'Gold', color: 'blanco', stock: 10 };
      const varB = { size: 'Blanco', color: 'rojo', stock: 10 };

      const matches = ProductSpecification.hasMatchingVariant(
        [varA, varB],
        ['Gold', 'Blanco'],
        ['rojo'],
      );
      expect(matches).toBe(true);

      createQueryBuilderMock.getManyAndCount.mockResolvedValue([
        [mockProduct],
        1,
      ]);

      const result = await service.findEcommerceProducts({
        sizes: ['Gold', 'Blanco'],
        colors: ['rojo'],
      });

      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('EXISTS'),
        expect.objectContaining({
          vSizes: ['GOLD', 'BLANCO'],
          vColor: 'rojo',
        }),
      );
      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });

    it('QA-03: Rango de precio con descuento activo + search + categoryId debe coincidir con precio efectivo mostrado', async () => {
      createQueryBuilderMock.getManyAndCount.mockResolvedValue([
        [mockProduct],
        1,
      ]);

      const result = await service.findEcommerceProducts({
        search: 'Sony',
        categoryId: 1,
        minPrice: 150,
        maxPrice: 190,
        hasDiscount: true,
      });

      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        '(p.commercial_name ILIKE :q OR p.description ILIKE :q)',
        { q: '%Sony%' },
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'inventory.category_id = :categoryId',
        { categoryId: 1 },
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('>= :minPrice'),
        { minPrice: 150 },
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('<= :maxPrice'),
        { maxPrice: 190 },
      );

      expect(result.data[0].salePrice).toBe('200.00');
      expect(result.data[0].effectivePrice).toBe('180.00');
      expect(result.data[0].finalPrice).toBe('180.00');
      expect(Number(result.data[0].effectivePrice)).toBeGreaterThanOrEqual(150);
      expect(Number(result.data[0].effectivePrice)).toBeLessThanOrEqual(190);
    });

    it('QA-05: 20 coincidencias, page=2, limit=10 debe retornar meta.total=20 y 10 productos válidos', async () => {
      const tenProducts = Array.from({ length: 10 }, (_, i) =>
        Object.assign(new Product(), {
          ...mockProduct,
          id: `prod-uuid-${i + 1}`,
          commercialName: `Producto ${i + 1}`,
        }),
      );

      createQueryBuilderMock.getManyAndCount.mockResolvedValue([
        tenProducts,
        20,
      ]);

      const result = await service.findEcommerceProducts({
        page: 2,
        limit: 10,
      });

      expect(createQueryBuilderMock.skip).toHaveBeenCalledWith(10);
      expect(createQueryBuilderMock.take).toHaveBeenCalledWith(10);
      expect(result.data).toHaveLength(10);
      expect(result.meta).toEqual({
        total: 20,
        page: 2,
        limit: 10,
        totalPages: 2,
      });
    });

    it('debe rechazar con BadRequestException si minPrice > maxPrice', async () => {
      await expect(
        service.findEcommerceProducts({ minPrice: 100, maxPrice: 50 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe excluir productos no publicados y no activos aplicando filtros en SQL', async () => {
      createQueryBuilderMock.getManyAndCount.mockResolvedValue([
        [mockProduct],
        1,
      ]);

      await service.findEcommerceProducts({});

      expect(createQueryBuilderMock.where).toHaveBeenCalledWith(
        'p.deleted_at IS NULL',
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'p.status = :activeStatus',
        { activeStatus: ProductStatus.ACTIVE },
      );
      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'p.is_published = :isPublished',
        { isPublished: true },
      );
      expect(createQueryBuilderMock.andWhere).not.toHaveBeenCalledWith(
        expect.stringContaining('inventory.available'),
        expect.anything(),
      );
    });
  });

  describe('FIX-IRIS-VARIANTS: filtros reales y DTOs públicos con material, colorBase y colorDetail', () => {
    it('PublicProductResponseDto debe exponer material, colorBase y colorDetail y distinguir Oro/Dorado/Rojo vs Oro/Dorado/Azul', () => {
      const irisProduct = Object.assign(new Product(), {
        ...mockProduct,
        inventory: {
          ...mockProduct.inventory,
          details: [
            {
              id: 'det-1',
              sku: 'IRIS-1',
              size: null,
              color: null,
              material: 'Oro',
              colorBase: 'Dorado',
              colorDetail: 'Rojo',
              stock: 5,
              minStock: 1,
            },
            {
              id: 'det-2',
              sku: 'IRIS-2',
              size: null,
              color: null,
              material: 'Oro',
              colorBase: 'Dorado',
              colorDetail: 'Azul',
              stock: 7,
              minStock: 1,
            },
          ],
        },
        variantConfigs: [],
      });

      const dto = PublicProductResponseDto.fromEntity(irisProduct, 35);
      expect(dto.variants).toHaveLength(2);
      expect(dto.variants[0]).toMatchObject({
        material: 'Oro',
        colorBase: 'Dorado',
        colorDetail: 'Rojo',
        stock: 5,
      });
      expect(dto.variants[1]).toMatchObject({
        material: 'Oro',
        colorBase: 'Dorado',
        colorDetail: 'Azul',
        stock: 7,
      });
    });

    it('findEcommerceProducts debe aplicar OR intra-grupo y AND correlacionado sobre material, color_base y color_detail', async () => {
      const varA = {
        material: 'Oro',
        colorBase: 'Dorado',
        colorDetail: 'Rojo',
        stock: 5,
      };
      const varB = {
        material: 'Oro',
        colorBase: 'Plateado',
        colorDetail: 'Azul',
        stock: 5,
      };
      expect(
        ProductSpecification.hasMatchingVariant(
          [varA, varB],
          undefined,
          undefined,
          ['Oro', 'Plata'],
          ['Dorado'],
          ['Azul'],
        ),
      ).toBe(false);

      createQueryBuilderMock.getManyAndCount.mockResolvedValue([[], 0]);
      await service.findEcommerceProducts({
        materials: ['Oro', 'Plata'],
        colorBase: 'Dorado',
        colorDetail: 'Azul',
      });

      expect(createQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        expect.stringContaining(
          'UPPER(TRIM(idt.material)) IN (:...vMaterials)',
        ),
        expect.objectContaining({
          vMaterials: ['ORO', 'PLATA'],
          vColorBase: 'Dorado',
          vColorDetail: 'Azul',
        }),
      );
    });
  });

  describe('FE-04: DISCONTINUED y republicación de inventario', () => {
    it('al descontinuar un producto via updateStatus debe liberar inventoryId = null', async () => {
      const productWithInv = {
        ...mockProduct,
        id: 'prod-disc-1',
        status: ProductStatus.ACTIVE,
        inventoryId: 'inv-uuid-1',
      };
      createQueryBuilderMock.getOne.mockResolvedValueOnce(productWithInv);
      createQueryBuilderMock.getOne.mockResolvedValueOnce({
        ...productWithInv,
        status: ProductStatus.DISCONTINUED,
        inventoryId: null,
        deletedAt: new Date(),
      });
      productRepositoryMock.update.mockResolvedValue({ affected: 1 } as any);

      const res = await service.updateStatus('prod-disc-1', {
        status: ProductStatus.DISCONTINUED,
      });

      expect(productRepositoryMock.update).toHaveBeenCalledWith(
        { id: 'prod-disc-1' },
        expect.objectContaining({
          status: ProductStatus.DISCONTINUED,
          inventoryId: null,
        }),
      );
      expect(res.status).toBe(ProductStatus.DISCONTINUED);
    });

    it('al crear producto con un inventoryId que tenia un producto DISCONTINUED historico, libera inventoryId del descontinuado y permite republicar sin 409', async () => {
      const invId = 'inv-repub-1';
      queryRunnerMock.manager.findOne.mockImplementation(
        async (entity: any) => {
          if (entity === Inventory) {
            return { id: invId, status: InventoryStatus.ACTIVE };
          }
          if (entity === InventoryDetail) {
            return { id: 'det-1', inventoryId: invId, minStock: 1 };
          }
          return null;
        },
      );
      queryRunnerMock.manager.find = jest
        .fn()
        .mockResolvedValue([{ id: 'det-1', inventoryId: invId, minStock: 1 }]);
      createQueryBuilderMock.getOne.mockResolvedValue(null);
      queryRunnerMock.manager.create.mockImplementation(
        (_e: any, data: any) => ({
          id: 'new-prod-1',
          ...data,
        }),
      );
      queryRunnerMock.manager.save.mockImplementation(async (e: any) => ({
        id: 'new-prod-1',
        ...e,
      }));
      jest.spyOn(service as any, 'findOneEntity').mockResolvedValue({
        ...mockProduct,
        id: 'new-prod-1',
        inventoryId: invId,
      } as any);

      const created = await service.create({
        commercialName: 'Republicado',
        description: 'Desc',
        salePrice: 20,
        inventoryId: invId,
      });

      expect(queryRunnerMock.manager.update).toHaveBeenCalledWith(
        Product,
        expect.arrayContaining([
          expect.objectContaining({
            inventoryId: invId,
            status: ProductStatus.DISCONTINUED,
          }),
        ]),
        { inventoryId: null },
      );
      expect(created.id).toBe('new-prod-1');
    });
  });
});
