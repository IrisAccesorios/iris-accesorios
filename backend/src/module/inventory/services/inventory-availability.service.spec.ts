import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  NotFoundException,
  BadRequestException,
  UnprocessableEntityException,
  ConflictException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InventoryAvailabilityService } from './inventory-availability.service';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { Inventory } from '../entities/inventory.entity';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { ReservationStatus } from '../enums/reservation-status.enum';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { ProductStatus } from '../../products/enums/product-status.enum';

describe('InventoryAvailabilityService (Unit Tests - BE-FIX-INV-01)', () => {
  let service: InventoryAvailabilityService;

  const mockDetailRepo = {
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const mockReservationRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const mockVariantConfigRepo = {
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const mockManager = {
    createQueryBuilder: jest.fn(),
    findOne: jest.fn(),
    findOneOrFail: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
    count: jest.fn(),
  };

  const mockDataSource = {
    manager: mockManager,
    transaction: jest.fn((cb) => cb(mockManager)),
  };

  const validProductId = '11111111-1111-4111-8111-111111111111';
  const validVariantIdM = '22222222-2222-4222-8222-222222222222';
  const validVariantIdL = '33333333-3333-4333-8333-333333333333';
  const validDetailIdM = '44444444-4444-4444-8444-444444444444';
  const validDetailIdL = '55555555-5555-4555-8555-555555555555';
  const validOrderId = '66666666-6666-4666-8666-666666666666';

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryAvailabilityService,
        {
          provide: getRepositoryToken(InventoryDetail),
          useValue: mockDetailRepo,
        },
        {
          provide: getRepositoryToken(InventoryReservation),
          useValue: mockReservationRepo,
        },
        {
          provide: getRepositoryToken(ProductVariantConfig),
          useValue: mockVariantConfigRepo,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    service = module.get<InventoryAvailabilityService>(
      InventoryAvailabilityService,
    );
  });

  describe('1. Consulta de Disponibilidad Neta (getNetAvailability)', () => {
    it('debe calcular disponibilidad neta exitosa descontando únicamente reservas activas vigentes (Físico: 10, Reservas: 3 => Disponible: 7)', async () => {
      const mockVariantConfig: any = {
        id: validVariantIdM,
        productId: validProductId,
        inventoryDetailId: validDetailIdM,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: validDetailIdM,
          sku: 'SKU-SHIRT-M',
          size: 'M',
          color: '#FF0000',
          stock: 10,
          minStock: 2,
          branchId: null,
        },
      };

      const qbVariant = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockVariantConfig),
      };

      const qbReservation = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ totalReserved: '3' }),
      };

      mockManager.createQueryBuilder
        .mockReturnValueOnce(qbVariant)
        .mockReturnValueOnce(qbReservation);

      const result = await service.getNetAvailability({
        productId: validProductId,
        variantId: validVariantIdM,
      });

      expect(result.productId).toBe(validProductId);
      expect(result.variantId).toBe(validVariantIdM);
      expect(result.physicalStock).toBe(10);
      expect(result.reservedStock).toBe(3);
      expect(result.availableStock).toBe(7);
      expect(result.isAvailable).toBe(true);
      expect(result.status).toBe('IN_STOCK');
    });

    it('debe rechazar con BadRequestException (400) cuando el productId no es un UUID válido', async () => {
      await expect(
        service.getNetAvailability({
          productId: 'invalido-no-uuid',
          variantId: validVariantIdM,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con UnprocessableEntityException (422) cuando el variantId no es un UUID válido o es nulo', async () => {
      await expect(
        service.getNetAvailability({
          productId: validProductId,
          variantId: '',
        }),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('debe lanzar NotFoundException (404) cuando la combinación producto/variante no existe', async () => {
      const qbVariant = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };
      mockManager.createQueryBuilder.mockReturnValueOnce(qbVariant);

      await expect(
        service.getNetAvailability({
          productId: validProductId,
          variantId: validVariantIdM,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe rechazar con UnprocessableEntityException (422) si el producto está soft-deleted (deletedAt != null)', async () => {
      const mockVariantConfig: any = {
        id: validVariantIdM,
        productId: validProductId,
        inventoryDetailId: validDetailIdM,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: new Date(),
        },
        inventoryDetail: {
          id: validDetailIdM,
          stock: 10,
        },
      };

      const qbVariant = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockVariantConfig),
      };
      mockManager.createQueryBuilder.mockReturnValueOnce(qbVariant);

      await expect(
        service.getNetAvailability({
          productId: validProductId,
          variantId: validVariantIdM,
        }),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('debe retornar 0 disponible y OUT_OF_STOCK cuando las reservas igualan o superan el stock físico (reservas >= físico)', async () => {
      const mockVariantConfig: any = {
        id: validVariantIdM,
        productId: validProductId,
        inventoryDetailId: validDetailIdM,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: validDetailIdM,
          sku: 'SKU-SHIRT-M',
          size: 'M',
          color: '#FF0000',
          stock: 5,
          minStock: 1,
          branchId: null,
        },
      };

      const qbVariant = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockVariantConfig),
      };

      const qbReservation = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ totalReserved: '7' }), // 7 reservas > 5 físicos
      };

      mockManager.createQueryBuilder
        .mockReturnValueOnce(qbVariant)
        .mockReturnValueOnce(qbReservation);

      const result = await service.getNetAvailability({
        productId: validProductId,
        variantId: validVariantIdM,
      });

      expect(result.physicalStock).toBe(5);
      expect(result.reservedStock).toBe(7);
      expect(result.availableStock).toBe(0);
      expect(result.isAvailable).toBe(false);
      expect(result.status).toBe('OUT_OF_STOCK');
    });

    it('debe tratar inventario físico negativo heredado como 0 disponible (MAX(0, -2 - 0) = 0)', async () => {
      const mockVariantConfig: any = {
        id: validVariantIdM,
        productId: validProductId,
        inventoryDetailId: validDetailIdM,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: validDetailIdM,
          sku: 'SKU-SHIRT-M',
          size: 'M',
          color: '#FF0000',
          stock: -2, // Negativo heredado
          minStock: 1,
          branchId: null,
        },
      };

      const qbVariant = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockVariantConfig),
      };

      const qbReservation = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ totalReserved: '0' }),
      };

      mockManager.createQueryBuilder
        .mockReturnValueOnce(qbVariant)
        .mockReturnValueOnce(qbReservation);

      const result = await service.getNetAvailability({
        productId: validProductId,
        variantId: validVariantIdM,
      });

      expect(result.physicalStock).toBe(-2);
      expect(result.availableStock).toBe(0);
      expect(result.isAvailable).toBe(false);
      expect(result.status).toBe('OUT_OF_STOCK');
    });

    it('debe garantizar idempotencia y ausencia de mutaciones en DB durante consultas de lectura', async () => {
      const mockVariantConfig: any = {
        id: validVariantIdM,
        productId: validProductId,
        inventoryDetailId: validDetailIdM,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: validDetailIdM,
          sku: 'SKU-SHIRT-M',
          size: 'M',
          color: '#FF0000',
          stock: 20,
          minStock: 5,
          branchId: null,
        },
      };

      const createQb = () => ({
        variant: {
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockVariantConfig),
        },
        res: {
          select: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getRawOne: jest.fn().mockResolvedValue({ totalReserved: '5' }),
        },
      });

      const qb1 = createQb();
      mockManager.createQueryBuilder
        .mockReturnValueOnce(qb1.variant)
        .mockReturnValueOnce(qb1.res);

      const res1 = await service.getNetAvailability({
        productId: validProductId,
        variantId: validVariantIdM,
      });

      const qb2 = createQb();
      mockManager.createQueryBuilder
        .mockReturnValueOnce(qb2.variant)
        .mockReturnValueOnce(qb2.res);

      const res2 = await service.getNetAvailability({
        productId: validProductId,
        variantId: validVariantIdM,
      });

      expect(res1.availableStock).toBe(res2.availableStock);
      expect(res1.reservedStock).toBe(res2.reservedStock);
      // Verificar que save, update o delete NUNCA fueron llamados
      expect(mockManager.save).not.toHaveBeenCalled();
    });
  });

  describe('2. Aislamiento Estricto de Reservas (BE-FIX-INV-01: Talla M NO compromete Talla L)', () => {
    it('una reserva activa en Variante M no debe alterar ni descontar las existencias disponibles de Variante L del mismo producto', async () => {
      // Variante M: 10 físicos, 4 reservados => 6 disponibles
      const mockVariantM: any = {
        id: validVariantIdM,
        productId: validProductId,
        inventoryDetailId: validDetailIdM,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: validDetailIdM,
          sku: 'SKU-SHIRT-M',
          size: 'M',
          color: '#FF0000',
          stock: 10,
          minStock: 2,
        },
      };

      // Variante L: 10 físicos, 0 reservados => 10 disponibles
      const mockVariantL: any = {
        id: validVariantIdL,
        productId: validProductId,
        inventoryDetailId: validDetailIdL,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: validDetailIdL,
          sku: 'SKU-SHIRT-L',
          size: 'L',
          color: '#FF0000',
          stock: 10,
          minStock: 2,
        },
      };

      // Consulta Variante M
      mockManager.createQueryBuilder
        .mockReturnValueOnce({
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockVariantM),
        })
        .mockReturnValueOnce({
          select: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getRawOne: jest.fn().mockResolvedValue({ totalReserved: '4' }), // 4 unidades reservadas de M
        });

      const resultM = await service.getNetAvailability({
        productId: validProductId,
        variantId: validVariantIdM,
      });

      // Consulta Variante L (aislada por detailId)
      mockManager.createQueryBuilder
        .mockReturnValueOnce({
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockVariantL),
        })
        .mockReturnValueOnce({
          select: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getRawOne: jest.fn().mockResolvedValue({ totalReserved: '0' }), // 0 unidades de L reservadas
        });

      const resultL = await service.getNetAvailability({
        productId: validProductId,
        variantId: validVariantIdL,
      });

      // Verificación inquebrantable del aislamiento
      expect(resultM.availableStock).toBe(6);
      expect(resultL.availableStock).toBe(10); // L mantiene sus 10 intactas
      expect(resultL.reservedStock).toBe(0);
    });
  });

  describe('3. Creación de Reservas Atómicas (reserveStock)', () => {
    it('debe crear exitosamente la reserva persistida con variantId e inventoryDetailId cuando hay stock suficiente', async () => {
      const mockVariantConfig: any = {
        id: validVariantIdM,
        productId: validProductId,
        inventoryDetailId: validDetailIdM,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: validDetailIdM,
          inventoryId: 'inv-uuid-1',
          sku: 'SKU-SHIRT-M',
          size: 'M',
          color: '#FF0000',
          stock: 10,
          minStock: 2,
          branchId: null,
        },
      };

      // Mocks para getNetAvailability con lockForUpdate = true
      mockManager.createQueryBuilder
        .mockReturnValueOnce({
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockVariantConfig),
        })
        .mockReturnValueOnce({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          getOne: jest
            .fn()
            .mockResolvedValue(mockVariantConfig.inventoryDetail),
        })
        .mockReturnValueOnce({
          select: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getRawOne: jest.fn().mockResolvedValue({ totalReserved: '2' }),
        });

      mockManager.findOneOrFail.mockResolvedValue({
        inventoryId: 'inv-uuid-1',
      });
      mockManager.findOne.mockResolvedValue({
        id: 'inv-uuid-1',
        reserved: 2,
      });
      mockManager.create.mockImplementation((entity, data) => ({
        ...data,
        id: 'new-res-id',
      }));
      mockManager.save.mockImplementation((entity, data) =>
        Promise.resolve(data),
      );

      const reservation = await service.reserveStock({
        orderId: validOrderId,
        productId: validProductId,
        variantId: validVariantIdM,
        quantity: 3,
        expiresAt: new Date(Date.now() + 1800000),
      });

      expect(reservation.variantId).toBe(validVariantIdM);
      expect(reservation.inventoryDetailId).toBe(validDetailIdM);
      expect(reservation.quantity).toBe(3);
      expect(reservation.status).toBe(ReservationStatus.ACTIVE);
      expect(mockManager.save).toHaveBeenCalled();
    });

    it('debe rechazar con ConflictException (409) si la cantidad solicitada supera el stock disponible', async () => {
      const mockVariantConfig: any = {
        id: validVariantIdM,
        productId: validProductId,
        inventoryDetailId: validDetailIdM,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: validDetailIdM,
          inventoryId: 'inv-uuid-1',
          sku: 'SKU-SHIRT-M',
          size: 'M',
          color: '#FF0000',
          stock: 4, // 4 en bodega
          minStock: 2,
          branchId: null,
        },
      };

      mockManager.createQueryBuilder
        .mockReturnValueOnce({
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockVariantConfig),
        })
        .mockReturnValueOnce({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          getOne: jest
            .fn()
            .mockResolvedValue(mockVariantConfig.inventoryDetail),
        })
        .mockReturnValueOnce({
          select: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getRawOne: jest.fn().mockResolvedValue({ totalReserved: '2' }), // 2 reservados => 2 disponibles
        });

      // Solicitar 5 unidades (supera los 2 disponibles)
      await expect(
        service.reserveStock({
          orderId: validOrderId,
          productId: validProductId,
          variantId: validVariantIdM,
          quantity: 5,
          expiresAt: new Date(Date.now() + 1800000),
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('BE-FIX-INV-02: debe rechazar con UnprocessableEntityException (422) si se omite la variante en un producto multivariante', async () => {
      mockManager.count = jest.fn().mockResolvedValue(3); // 3 variantes registradas

      await expect(
        service.reserveStock({
          orderId: validOrderId,
          productId: validProductId,
          variantId: '',
          quantity: 1,
          expiresAt: new Date(Date.now() + 1800000),
        }),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('BE-FIX-INV-02: debe permitir crear reserva persistida referenciando productVariantId', async () => {
      const mockVariantConfig: any = {
        id: validVariantIdM,
        productId: validProductId,
        inventoryDetailId: validDetailIdM,
        product: {
          id: validProductId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: validDetailIdM,
          inventoryId: 'inv-uuid-1',
          sku: 'SKU-SHIRT-M',
          size: 'M',
          color: '#FF0000',
          stock: 10,
          minStock: 2,
          branchId: null,
        },
      };

      mockManager.createQueryBuilder
        .mockReturnValueOnce({
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockVariantConfig),
        })
        .mockReturnValueOnce({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          getOne: jest
            .fn()
            .mockResolvedValue(mockVariantConfig.inventoryDetail),
        })
        .mockReturnValueOnce({
          select: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getRawOne: jest.fn().mockResolvedValue({ totalReserved: '0' }),
        });

      mockManager.findOneOrFail.mockResolvedValue({
        inventoryId: 'inv-uuid-1',
      });
      mockManager.findOne.mockResolvedValue({ id: 'inv-uuid-1', reserved: 0 });
      mockManager.create.mockImplementation((entity, data) => data);
      mockManager.save.mockImplementation((entity, data) =>
        Promise.resolve(data),
      );

      const res = await service.reserveStock({
        orderId: validOrderId,
        productId: validProductId,
        productVariantId: validVariantIdM,
        quantity: 2,
        expiresAt: new Date(Date.now() + 1800000),
      });

      expect(res.productVariantId).toBe(validVariantIdM);
      expect(res.isAmbiguous).toBe(false);
    });
  });

  describe('5. Reporte de Auditoría de Reservas Históricas Ambiguas (BE-FIX-INV-02)', () => {
    it('debe listar y contabilizar reservas ambiguas aisladas para conciliación manual', async () => {
      mockReservationRepo.find.mockResolvedValue([
        {
          id: 'res-amb-1',
          orderId: validOrderId,
          productId: validProductId,
          quantity: 2,
          status: ReservationStatus.AMBIGUOUS_HISTORICAL,
          auditNotes: 'BE-FIX-INV-02: Reserva histórica ambigua',
        },
      ]);

      mockReservationRepo.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(45),
      });

      const report = await service.getAmbiguousHistoricalReservationsReport();

      expect(report.totalAmbiguous).toBe(1);
      expect(report.totalBackfilled).toBe(45);
      expect(report.ambiguousReservations[0].id).toBe('res-amb-1');
      expect(report.ambiguousReservations[0].status).toBe(
        ReservationStatus.AMBIGUOUS_HISTORICAL,
      );
    });
  });

  describe('4. Liberación Idempotente y Consumo de Reservas', () => {
    const validResId1 = '77777777-7777-4777-8777-777777777771';
    const validResId2 = '77777777-7777-4777-8777-777777777772';
    const validResId3 = '77777777-7777-4777-8777-777777777773';

    it('debe liberar una reserva activa decrementando la reserva y marcando status RELEASED', async () => {
      const mockReservation = {
        id: validResId1,
        status: ReservationStatus.ACTIVE,
        quantity: 3,
        inventoryId: 'inv-uuid-1',
      };

      mockManager.createQueryBuilder.mockReturnValueOnce({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockReservation),
      });

      mockManager.findOne.mockResolvedValue({
        id: 'inv-uuid-1',
        reserved: 5,
      });
      mockManager.save.mockResolvedValue({});

      const releaseResult = await service.releaseReservation(validResId1);

      expect(releaseResult.released).toBe(true);
      expect(releaseResult.releasedQuantity).toBe(3);
      expect(releaseResult.status).toBe(ReservationStatus.RELEASED);
      expect(mockReservation.status).toBe(ReservationStatus.RELEASED);
    });

    it('debe retornar éxito de forma idempotente sin alteraciones si la reserva ya estaba en status RELEASED', async () => {
      const mockReservation = {
        id: validResId2,
        status: ReservationStatus.RELEASED,
        quantity: 3,
      };

      mockManager.createQueryBuilder.mockReturnValueOnce({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockReservation),
      });

      const releaseResult = await service.releaseReservation(validResId2);

      expect(releaseResult.released).toBe(true);
      expect(releaseResult.releasedQuantity).toBe(0);
      expect(mockManager.save).not.toHaveBeenCalled();
    });

    it('debe rechazar con ConflictException si se intenta liberar una reserva en status CONSUMED', async () => {
      const mockReservation = {
        id: validResId3,
        status: ReservationStatus.CONSUMED,
        quantity: 3,
      };

      mockManager.createQueryBuilder.mockReturnValueOnce({
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockReservation),
      });

      await expect(service.releaseReservation(validResId3)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('calculateAvailabilityStatus (BE-FIX-FAV-03)', () => {
    it('debe retornar IN_STOCK cuando stock es estrictamente mayor a minStock', () => {
      expect(
        InventoryAvailabilityService.calculateAvailabilityStatus(15, 5),
      ).toBe('IN_STOCK');
      expect(service.calculateAvailabilityStatus(6, 5)).toBe('IN_STOCK');
      expect(
        InventoryAvailabilityService.calculateAvailabilityStatus(1, 0),
      ).toBe('IN_STOCK');
    });

    it('debe retornar LOW_STOCK cuando stock es mayor a 0 y menor o igual a minStock', () => {
      expect(
        InventoryAvailabilityService.calculateAvailabilityStatus(5, 5),
      ).toBe('LOW_STOCK');
      expect(
        InventoryAvailabilityService.calculateAvailabilityStatus(1, 5),
      ).toBe('LOW_STOCK');
      expect(service.calculateAvailabilityStatus(3, 10)).toBe('LOW_STOCK');
    });

    it('debe retornar OUT_OF_STOCK cuando stock es menor o igual a 0', () => {
      expect(
        InventoryAvailabilityService.calculateAvailabilityStatus(0, 5),
      ).toBe('OUT_OF_STOCK');
      expect(
        InventoryAvailabilityService.calculateAvailabilityStatus(-2, 5),
      ).toBe('OUT_OF_STOCK');
      expect(
        InventoryAvailabilityService.calculateAvailabilityStatus(0, 0),
      ).toBe('OUT_OF_STOCK');
      expect(service.calculateAvailabilityStatus(0, 10)).toBe('OUT_OF_STOCK');
    });

    it('debe rechazar con BadRequestException cuando stock es null, undefined o NaN (rechazo de null ambiguos)', () => {
      expect(() =>
        InventoryAvailabilityService.calculateAvailabilityStatus(
          null as any,
          5,
        ),
      ).toThrow(BadRequestException);
      expect(() =>
        InventoryAvailabilityService.calculateAvailabilityStatus(
          undefined as any,
          5,
        ),
      ).toThrow(BadRequestException);
      expect(() =>
        InventoryAvailabilityService.calculateAvailabilityStatus(NaN, 5),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar con BadRequestException cuando minStock es null, undefined o NaN', () => {
      expect(() =>
        InventoryAvailabilityService.calculateAvailabilityStatus(
          10,
          null as any,
        ),
      ).toThrow(BadRequestException);
      expect(() =>
        InventoryAvailabilityService.calculateAvailabilityStatus(
          10,
          undefined as any,
        ),
      ).toThrow(BadRequestException);
      expect(() =>
        InventoryAvailabilityService.calculateAvailabilityStatus(10, NaN),
      ).toThrow(BadRequestException);
    });
  });
});
