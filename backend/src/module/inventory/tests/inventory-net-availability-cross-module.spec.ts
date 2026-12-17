import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { InventoryAvailabilityService } from '../services/inventory-availability.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import {
  VariantNetAvailabilityResult,
  ProductNetAvailabilityResult,
} from '../interfaces/inventory-availability.interface';
import {
  PublicProductDetailResponseDto,
  PublicProductResponseDto,
} from '../../products/dto/public-product-response.dto';
import { PosProductResponseDto } from '../../products/dto/pos-product-response.dto';
import { CartItemResponseDto } from '../../cart/dto/cart-response.dto';
import { Product } from '../../products/entities/product.entity';
import { ProductStatus } from '../../products/enums/product-status.enum';
import { InventoryStatus } from '../enums/inventory-status.enum';

describe('InventoryAvailabilityService - Unificación de Disponibilidad Neta (BE-FIX-INV-14)', () => {
  let service: InventoryAvailabilityService;
  let dataSource: DataSource;
  let mockQueryBuilder: any;

  beforeEach(async () => {
    mockQueryBuilder = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn(),
    };

    const mockDataSource = {
      createQueryBuilder: jest.fn(() => mockQueryBuilder),
      manager: {
        createQueryBuilder: jest.fn(() => mockQueryBuilder),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryAvailabilityService,
        { provide: DataSource, useValue: mockDataSource },
        { provide: getRepositoryToken(InventoryDetail), useValue: {} },
        { provide: getRepositoryToken(InventoryReservation), useValue: {} },
        { provide: getRepositoryToken(ProductVariantConfig), useValue: {} },
      ],
    }).compile();

    service = module.get<InventoryAvailabilityService>(
      InventoryAvailabilityService,
    );
    dataSource = module.get<DataSource>(DataSource);
  });

  describe('Fase RED: Agregación SQL por lotes (Zero N+1) y cálculo neto', () => {
    it('debe calcular en una sola consulta por lote el disponible neto = MAX(0, fisico - reservas_activas)', async () => {
      // Variante 1: Físico = 10, Reservas = 4 -> Neto = 6
      // Variante 2: Físico = 5, Reservas = 8 -> Neto = 0 (piso en 0, jamás negativo)
      const mockRawRows = [
        {
          variantId: 'var-1',
          productId: 'prod-1',
          inventoryDetailId: 'detail-1',
          sku: 'SKU-SHIRT-M-BLACK',
          branchId: 'branch-1',
          physicalStock: '10',
          minStock: '2',
          activeReservations: '4',
          netStock: '6',
        },
        {
          variantId: 'var-2',
          productId: 'prod-1',
          inventoryDetailId: 'detail-2',
          sku: 'SKU-SHIRT-L-BLACK',
          branchId: 'branch-1',
          physicalStock: '5',
          minStock: '2',
          activeReservations: '8',
          netStock: '0',
        },
      ];

      mockQueryBuilder.getRawMany.mockResolvedValue(mockRawRows);

      const result = await service.getBatchNetAvailability({
        variantIds: ['var-1', 'var-2'],
        branchId: 'branch-1',
      });

      expect(mockQueryBuilder.getRawMany).toHaveBeenCalledTimes(1);
      expect(result.size).toBe(2);

      const var1 = result.get('var-1')!;
      expect(var1.physicalStock).toBe(10);
      expect(var1.activeReservations).toBe(4);
      expect(var1.netStock).toBe(6);
      expect(var1.isAvailable).toBe(true);
      expect(var1.stockStatus).toBe('IN_STOCK');

      const var2 = result.get('var-2')!;
      expect(var2.physicalStock).toBe(5);
      expect(var2.activeReservations).toBe(8);
      expect(var2.netStock).toBe(0);
      expect(var2.isAvailable).toBe(false);
      expect(var2.stockStatus).toBe('OUT_OF_STOCK');
    });

    it('debe calcular la disponibilidad agregada del producto padre como la suma exacta de sus variantes netas', async () => {
      // Producto con 2 variantes netas (6 + 0 = 6 disponible total)
      const mockRawRows = [
        {
          variantId: 'var-1',
          productId: 'prod-1',
          inventoryDetailId: 'detail-1',
          sku: 'SKU-1',
          branchId: 'branch-1',
          physicalStock: '10',
          minStock: '2',
          activeReservations: '4',
          netStock: '6',
        },
        {
          variantId: 'var-2',
          productId: 'prod-1',
          inventoryDetailId: 'detail-2',
          sku: 'SKU-2',
          branchId: 'branch-1',
          physicalStock: '5',
          minStock: '2',
          activeReservations: '5',
          netStock: '0',
        },
      ];

      mockQueryBuilder.getRawMany.mockResolvedValue(mockRawRows);

      const productMap = await service.getBatchProductAvailability(
        ['prod-1'],
        'branch-1',
      );

      expect(productMap.size).toBe(1);
      const prod1 = productMap.get('prod-1')!;
      expect(prod1.totalPhysicalStock).toBe(15);
      expect(prod1.totalActiveReservations).toBe(9);
      expect(prod1.totalNetStock).toBe(6); // 6 + 0
      expect(prod1.inStock).toBe(true);
      expect(prod1.variants.length).toBe(2);
    });

    it('debe retornar mapa vacío sin ejecutar consultas si los arreglos de entrada están vacíos', async () => {
      const result = await service.getBatchNetAvailability({
        variantIds: [],
        productIds: [],
      });

      expect(result.size).toBe(0);
      expect(mockQueryBuilder.getRawMany).not.toHaveBeenCalled();
    });

    it('debe aislar estrictamente por sucursal cuando branchId es proporcionado', async () => {
      mockQueryBuilder.getRawMany.mockResolvedValue([]);

      await service.getBatchNetAvailability({
        productIds: ['prod-1'],
        branchId: 'branch-target-uuid',
      });

      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('branchId'),
        expect.objectContaining({ branchId: 'branch-target-uuid' }),
      );
    });
  });

  describe('Fase GREEN & CONTRACT: Paridad consistente de disponibilidad neta entre módulos', () => {
    it('debe reflejar exactamente el mismo stock neto disponible en Catálogo Público, Detalle, POS y Carrito', () => {
      // Configuración sintética: Variante con stock físico = 10, reservas activas = 6 -> disponible = 4
      const variantConfigId = 'var-cfg-42';
      const inventoryDetailId = 'detail-inv-42';
      const physicalStock = 10;
      const activeReservations = 6;
      const expectedNetStock = Math.max(0, physicalStock - activeReservations); // 4

      const netStockMap = new Map<string, number>([
        [inventoryDetailId, expectedNetStock],
        [variantConfigId, expectedNetStock],
      ]);

      const mockProduct: Partial<Product> = {
        id: 'prod-42',
        commercialName: 'Camisa Oxford Formal',
        description: 'Camisa 100% algodón',
        salePrice: 120,
        discount: 0,
        discountStartsAt: null,
        discountEndsAt: null,
        status: ProductStatus.ACTIVE,
        isPublished: true,
        createdAt: new Date(),
        images: [],
        tags: [],
        inventory: {
          id: 'inv-42',
          stock: physicalStock,
          status: InventoryStatus.ACTIVE,
          details: [
            {
              id: inventoryDetailId,
              sku: 'SKU-OXFORD-42',
              size: 'M',
              color: 'Azul',
              stock: physicalStock,
              minStock: 2,
            } as any,
          ],
        } as any,
        variantConfigs: [
          {
            id: variantConfigId,
            productId: 'prod-42',
            inventoryDetailId,
            minStock: 2,
            inventoryDetail: {
              id: inventoryDetailId,
              sku: 'SKU-OXFORD-42',
              size: 'M',
              color: 'Azul',
              stock: physicalStock,
              minStock: 2,
            } as any,
          } as any,
        ],
      };

      // 1. DTO de Catálogo Público (Listado)
      const catalogDto = PublicProductResponseDto.fromEntity(
        mockProduct as Product,
        120,
        true,
        netStockMap,
      );
      expect(catalogDto.stockTotal).toBe(expectedNetStock); // 4, NO 10
      expect(catalogDto.variants[0].stock).toBe(expectedNetStock); // 4
      expect(catalogDto.inStock).toBe(true);

      // 2. DTO de Detalle de Producto Público
      const detailDto = PublicProductDetailResponseDto.fromEntity(
        mockProduct as Product,
        120,
        true,
        netStockMap,
      );
      expect(detailDto.stockTotal).toBe(expectedNetStock); // 4, NO 10
      expect(detailDto.variants[0].stock).toBe(expectedNetStock); // 4
      expect(detailDto.variants[0].available).toBe(true);

      // 3. DTO de Punto de Venta (POS)
      const posDto = PosProductResponseDto.fromEntity(
        mockProduct as Product,
        120,
        netStockMap,
      );
      expect(posDto.stock).toBe(expectedNetStock); // 4, NO 10
      expect(posDto.variants[0].stock).toBe(expectedNetStock); // 4

      // 4. DTO de Carrito de Compras (Cart)
      const mockCartItem: any = {
        id: 'item-uuid-1',
        cartId: 'cart-uuid-1',
        variantConfigId,
        variantConfig: {
          id: variantConfigId,
          inventoryDetailId,
          inventoryDetail: {
            id: inventoryDetailId,
            sku: 'SKU-OXFORD-42',
            size: 'M',
            color: 'Azul',
            stock: physicalStock,
          },
          product: {
            id: 'prod-42',
            commercialName: 'Camisa Oxford Formal',
            salePrice: 120,
            status: ProductStatus.ACTIVE,
            isPublished: true,
          },
        },
        quantity: 2,
        unitPrice: 120,
        effectivePrice: 120,
        itemDiscount: 0,
        total: 240,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const cartItemDto = CartItemResponseDto.fromEntity(
        mockCartItem,
        expectedNetStock,
      );
      expect(cartItemDto.availableStock).toBe(expectedNetStock); // 4, NO 10

      // Consistencia total entre todos los canales
      expect(catalogDto.variants[0].stock).toBe(posDto.variants[0].stock);
      expect(posDto.variants[0].stock).toBe(cartItemDto.availableStock);
      expect(cartItemDto.availableStock).toBe(detailDto.variants[0].stock);
    });

    it('debe garantizar piso cero (MAX(0, ...)) cuando las reservas activas superan el stock físico', () => {
      const variantConfigId = 'var-cfg-oversold';
      const inventoryDetailId = 'detail-inv-oversold';
      const physicalStock = 5;
      const activeReservations = 12; // Reservas superan físico
      const expectedNetStock = Math.max(0, physicalStock - activeReservations); // Debe ser 0

      const netStockMap = new Map<string, number>([
        [inventoryDetailId, expectedNetStock],
        [variantConfigId, expectedNetStock],
      ]);

      const mockProduct: Partial<Product> = {
        id: 'prod-oversold',
        commercialName: 'Producto Sobrereservado',
        salePrice: 50,
        status: ProductStatus.ACTIVE,
        isPublished: true,
        images: [],
        tags: [],
        inventory: {
          id: 'inv-oversold',
          stock: physicalStock,
          status: InventoryStatus.ACTIVE,
          details: [
            {
              id: inventoryDetailId,
              sku: 'SKU-OVERSOLD',
              size: 'U',
              color: 'Gris',
              stock: physicalStock,
              minStock: 1,
            } as any,
          ],
        } as any,
        variantConfigs: [
          {
            id: variantConfigId,
            productId: 'prod-oversold',
            inventoryDetailId,
            minStock: 1,
            inventoryDetail: {
              id: inventoryDetailId,
              sku: 'SKU-OVERSOLD',
              size: 'U',
              color: 'Gris',
              stock: physicalStock,
              minStock: 1,
            } as any,
          } as any,
        ],
      };

      const catalogDto = PublicProductResponseDto.fromEntity(
        mockProduct as Product,
        50,
        true,
        netStockMap,
      );
      expect(catalogDto.stockTotal).toBe(0);
      expect(catalogDto.variants[0].stock).toBe(0);
      expect(catalogDto.variants[0].stockStatus).toBe('OUT_OF_STOCK');

      const posDto = PosProductResponseDto.fromEntity(
        mockProduct as Product,
        50,
        netStockMap,
      );
      expect(posDto.stock).toBe(0);
      expect(posDto.variants[0].stock).toBe(0);
    });
  });
});
