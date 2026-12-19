import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { UpdateProductDto } from './dto/update-product.dto';
import { ProductResponseDto } from './dto/product-response.dto';
import { ProductStatus } from './enums/product-status.enum';

describe('ProductsController', () => {
  let controller: ProductsController;
  let service: ProductsService;

  const mockProductResponse: ProductResponseDto = {
    id: 'prod-uuid-1',
    inventoryId: 'inv-uuid-1',
    commercialName: 'Audífonos Sony Pro',
    description: 'Audífonos inalámbricos',
    salePrice: 200.0,
    discount: 15,
    effectivePrice: 170.0,
    discountStartsAt: new Date(Date.now() + 3600000),
    discountEndsAt: new Date(Date.now() + 86400000),
    status: ProductStatus.ACTIVE,
    isPublished: true,
    publishedAt: new Date(),
    createdById: 'user-uuid-1',
    updatedById: 'user-uuid-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    images: [],
    tags: [],
    variantConfigs: [],
    inventory: null,
  };

  const mockProductsService = {
    update: jest.fn(),
    create: jest.fn(),
    findAll: jest.fn(),
    findPublished: jest.fn(),
    findOne: jest.fn(),
    findOnePublished: jest.fn(),
    updateStatus: jest.fn(),
    remove: jest.fn(),
    uploadProductImage: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProductsController],
      providers: [
        {
          provide: ProductsService,
          useValue: mockProductsService,
        },
      ],
    }).compile();

    controller = module.get<ProductsController>(ProductsController);
    service = module.get<ProductsService>(ProductsService);
    jest.clearAllMocks();
  });

  describe('PATCH /products/:id (update)', () => {
    it('debe actualizar parcialmente el descuento y devolver respuesta estructurada en data', async () => {
      const updateDto: UpdateProductDto = {
        discount: 15,
        discountEndsAt: '2026-12-31T23:59:59.000Z',
      };
      const user = { id: 'admin-uuid-1' };

      mockProductsService.update.mockResolvedValue(mockProductResponse);

      const response = await controller.update('prod-uuid-1', updateDto, user);

      expect(service.update).toHaveBeenCalledWith(
        'prod-uuid-1',
        updateDto,
        user,
      );
      expect(response).toEqual({ data: mockProductResponse });
      expect(response.data.discount).toBe(15);
      expect(response.data.effectivePrice).toBe(170.0);
    });

    it('debe propagar UnprocessableEntityException (422) cuando el descuento o sus fechas son inválidos', async () => {
      const updateDto: UpdateProductDto = {
        discount: 150,
      };

      mockProductsService.update.mockRejectedValue(
        new UnprocessableEntityException(
          'El porcentaje de descuento debe ser un número entre 0 y 100',
        ),
      );

      await expect(
        controller.update('prod-uuid-1', updateDto, { id: 'user-1' }),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('debe propagar NotFoundException (404) si el producto no existe', async () => {
      mockProductsService.update.mockRejectedValue(
        new NotFoundException('Producto con id non-existent no encontrado'),
      );

      await expect(
        controller.update('non-existent', { discount: 10 }, { id: 'user-1' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe propagar ConflictException (409) si el producto está discontinuado', async () => {
      mockProductsService.update.mockRejectedValue(
        new ConflictException(
          'Un producto discontinuado no puede ser modificado',
        ),
      );

      await expect(
        controller.update('prod-uuid-1', { discount: 10 }, { id: 'user-1' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('POST /products (FE-04 INVENTORY_ALREADY_PUBLISHED)', () => {
    it('propaga HTTP 409 con código INVENTORY_ALREADY_PUBLISHED compatible con AllExceptionsFilter', async () => {
      mockProductsService.create.mockRejectedValueOnce(
        new ConflictException({
          code: 'INVENTORY_ALREADY_PUBLISHED',
          message:
            'El inventario seleccionado ya se encuentra asociado a un producto activo',
        }),
      );

      try {
        await controller.create(
          {
            inventoryId: 'inv-uuid-1',
            commercialName: 'Audífonos Sony Pro',
            salePrice: 199.99,
          },
          { id: 'admin-1' },
        );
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
    });
  });
});
