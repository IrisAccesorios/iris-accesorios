import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { InventoryAvailabilityService } from '../services/inventory-availability.service';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { Inventory } from '../entities/inventory.entity';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { ReservationStatus } from '../enums/reservation-status.enum';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { ProductStatus } from '../../products/enums/product-status.enum';

describe('InventoryAvailabilityService (Integration & Concurrency Tests)', () => {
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
  };

  const mockDataSource = {
    manager: mockManager,
    transaction: jest.fn((cb) => cb(mockManager)),
  };

  const productId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const variantIdM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const variantIdL = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const detailIdM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const detailIdL = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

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

  describe('Concurrencia y Aislamiento entre Variantes', () => {
    it('debe permitir reservas concurrentes sobre distintas variantes del mismo producto sin colisión', async () => {
      const mockVariantConfigM: any = {
        id: variantIdM,
        productId,
        inventoryDetailId: detailIdM,
        product: {
          id: productId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: detailIdM,
          inventoryId: 'inv-master-1',
          sku: 'SKU-M',
          size: 'M',
          color: '#000000',
          stock: 20,
          minStock: 2,
        },
      };

      const mockVariantConfigL: any = {
        id: variantIdL,
        productId,
        inventoryDetailId: detailIdL,
        product: {
          id: productId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: detailIdL,
          inventoryId: 'inv-master-1',
          sku: 'SKU-L',
          size: 'L',
          color: '#000000',
          stock: 20,
          minStock: 2,
        },
      };

      // Mock setup para ejecución concurrente
      mockManager.createQueryBuilder.mockImplementation((entity: any) => {
        if (entity === ProductVariantConfig) {
          return {
            leftJoinAndSelect: jest.fn().mockReturnThis(),
            where: jest
              .fn()
              .mockImplementation((clause: string, params: any) => {
                const selectedConfig =
                  params?.variantId === variantIdM
                    ? mockVariantConfigM
                    : mockVariantConfigL;
                return {
                  andWhere: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue(selectedConfig),
                };
              }),
          };
        }
        if (entity === InventoryDetail) {
          return {
            setLock: jest.fn().mockReturnThis(),
            where: jest
              .fn()
              .mockImplementation((clause: string, params: any) => {
                const detail =
                  params?.detailId === detailIdM
                    ? mockVariantConfigM.inventoryDetail
                    : mockVariantConfigL.inventoryDetail;
                return {
                  getOne: jest.fn().mockResolvedValue(detail),
                };
              }),
          };
        }
        if (entity === InventoryReservation) {
          return {
            select: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            getRawOne: jest.fn().mockResolvedValue({ totalReserved: '0' }),
          };
        }
        return {};
      });

      mockManager.findOneOrFail.mockImplementation((entity, opts) => {
        return Promise.resolve({ inventoryId: 'inv-master-1' });
      });

      mockManager.findOne.mockResolvedValue({
        id: 'inv-master-1',
        reserved: 0,
      });

      mockManager.create.mockImplementation((entity, data) => ({
        ...data,
        id: 'res-concurrent-' + Math.random(),
      }));
      mockManager.save.mockImplementation((entity, data) =>
        Promise.resolve(data),
      );

      // Disparar reservas concurrentes para variante M y variante L
      const [resM, resL] = await Promise.all([
        service.reserveStock({
          orderId: '11111111-1111-4111-8111-111111111111',
          productId,
          variantId: variantIdM,
          quantity: 5,
          expiresAt: new Date(Date.now() + 600000),
        }),
        service.reserveStock({
          orderId: '22222222-2222-4222-8222-222222222222',
          productId,
          variantId: variantIdL,
          quantity: 7,
          expiresAt: new Date(Date.now() + 600000),
        }),
      ]);

      expect(resM.variantId).toBe(variantIdM);
      expect(resM.inventoryDetailId).toBe(detailIdM);
      expect(resM.quantity).toBe(5);

      expect(resL.variantId).toBe(variantIdL);
      expect(resL.inventoryDetailId).toBe(detailIdL);
      expect(resL.quantity).toBe(7);
    });

    it('debe excluir automáticamente del cómputo de reservas comprometidas aquellas que hayan expirado (expiresAt <= NOW)', async () => {
      const mockVariantConfig: any = {
        id: variantIdM,
        productId,
        inventoryDetailId: detailIdM,
        product: {
          id: productId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: detailIdM,
          sku: 'SKU-M',
          size: 'M',
          color: '#000000',
          stock: 15,
          minStock: 3,
        },
      };

      // Mock de TypeORM query builder verificando que filtra expiresAt > now
      let capturedNowFilter: any = null;
      const mockReservationQb: any = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest
          .fn()
          .mockImplementation((clause: string, params: any) => {
            if (clause.includes('expiresAt > :now')) {
              capturedNowFilter = params?.now;
            }
            return mockReservationQb;
          }),
        getRawOne: jest.fn().mockResolvedValue({ totalReserved: '0' }),
      };

      mockManager.createQueryBuilder
        .mockReturnValueOnce({
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockVariantConfig),
        })
        .mockReturnValueOnce(mockReservationQb);

      const availability = await service.getNetAvailability({
        productId,
        variantId: variantIdM,
      });

      expect(capturedNowFilter).toBeInstanceOf(Date);
      expect(availability.availableStock).toBe(15);
      expect(availability.reservedStock).toBe(0);
    });

    it('debe aplicar bloqueo pesimista SELECT FOR UPDATE exclusivo sobre la variante al invocar con lockForUpdate', async () => {
      const mockVariantConfig: any = {
        id: variantIdM,
        productId,
        inventoryDetailId: detailIdM,
        product: {
          id: productId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: detailIdM,
          sku: 'SKU-M',
          size: 'M',
          color: '#000000',
          stock: 10,
        },
      };

      let lockModeUsed: any = null;
      mockManager.createQueryBuilder
        .mockReturnValueOnce({
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(mockVariantConfig),
        })
        .mockReturnValueOnce({
          setLock: jest.fn().mockImplementation((mode: string) => {
            lockModeUsed = mode;
            return {
              where: jest.fn().mockReturnThis(),
              getOne: jest
                .fn()
                .mockResolvedValue(mockVariantConfig.inventoryDetail),
            };
          }),
        })
        .mockReturnValueOnce({
          select: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getRawOne: jest.fn().mockResolvedValue({ totalReserved: '1' }),
        });

      await service.getNetAvailability(
        { productId, variantId: variantIdM },
        mockManager as any,
        true, // lockForUpdate
      );

      expect(lockModeUsed).toBe('pessimistic_write');
    });

    it('BE-FIX-INV-03: Simulación de dos checkouts concurrentes por la última unidad (stock = 1) -> exactamente 1 gana (201/200) y el segundo es rechazado con 409 Conflict', async () => {
      const physicalStock = 1;
      let activeReservations = 0;

      const mockVariantConfig: any = {
        id: variantIdM,
        productId,
        inventoryDetailId: detailIdM,
        product: {
          id: productId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        inventoryDetail: {
          id: detailIdM,
          inventoryId: 'inv-master-1',
          sku: 'SKU-LAST-UNIT',
          size: 'M',
          color: '#000000',
          stock: physicalStock,
        },
      };

      // Mock de transacción serializada pesimista que simula el lock exclusivo en Postgres
      let isLocked = false;
      const simulateLockedTransaction = async (
        cb: (tx: any) => Promise<any>,
      ) => {
        while (isLocked) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        isLocked = true;
        try {
          const fakeTx: any = {
            count: jest.fn().mockResolvedValue(1),
            createQueryBuilder: jest.fn((entity: any, alias: string) => {
              if (entity === ProductVariantConfig) {
                return {
                  leftJoinAndSelect: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  andWhere: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue(mockVariantConfig),
                };
              }
              if (entity === InventoryDetail) {
                return {
                  setLock: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue({
                    ...mockVariantConfig.inventoryDetail,
                    stock: physicalStock,
                  }),
                };
              }
              if (entity === InventoryReservation) {
                return {
                  select: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  andWhere: jest.fn().mockReturnThis(),
                  getRawOne: jest.fn().mockResolvedValue({
                    totalReserved: String(activeReservations),
                  }),
                };
              }
              if (entity === Inventory) {
                return {
                  setLock: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  getOne: jest.fn().mockResolvedValue({
                    id: 'inv-master-1',
                    reserved: activeReservations,
                  }),
                };
              }
              return {};
            }),
            findOneOrFail: jest
              .fn()
              .mockResolvedValue({ inventoryId: 'inv-master-1' }),
            findOne: jest.fn().mockResolvedValue({
              id: 'inv-master-1',
              reserved: activeReservations,
            }),
            create: jest.fn((ent, data) => data),
            save: jest.fn((ent, data) => {
              if (ent === InventoryReservation) {
                activeReservations += data.quantity;
              }
              return Promise.resolve(data);
            }),
          };

          return await cb(fakeTx);
        } finally {
          isLocked = false;
        }
      };

      jest
        .spyOn(mockDataSource, 'transaction')
        .mockImplementation(simulateLockedTransaction as any);

      // Disparar dos checkouts simultáneos compitiendo por 1 sola unidad
      const results = await Promise.allSettled([
        service.reserveVariantStock({
          orderId: '11111111-1111-4111-8111-111111111111',
          productId,
          variantId: variantIdM,
          quantity: 1,
          expiresAt: new Date(Date.now() + 600000),
        }),
        service.reserveVariantStock({
          orderId: '22222222-2222-4222-8222-222222222222',
          productId,
          variantId: variantIdM,
          quantity: 1,
          expiresAt: new Date(Date.now() + 600000),
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      // Exactamente 1 checkout tiene éxito
      expect(fulfilled).toHaveLength(1);
      // Exactamente 1 checkout es rechazado
      expect(rejected).toHaveLength(1);

      // El rechazado debe contener status 409 Conflict (InsufficientStockException)
      const error: any = rejected[0].reason;
      expect(error.getStatus ? error.getStatus() : error.status).toBe(409);
      expect(error.response.code).toBe('INSUFFICIENT_STOCK');

      // La disponibilidad neta final jamás es negativa
      const finalAvailable = Math.max(0, physicalStock - activeReservations);
      expect(finalAvailable).toBe(0);
      expect(activeReservations).toBe(1);
    });

    it('BE-FIX-INV-03: reserveMultipleVariantStocks ordena deterministamente las variantes de forma ascendente para evitar deadlocks', async () => {
      const lockAcquisitionOrder: string[] = [];

      jest
        .spyOn(service, 'reserveVariantStock')
        .mockImplementation((dto: any) => {
          lockAcquisitionOrder.push(dto.variantId);
          return Promise.resolve({ id: 'res-' + dto.variantId } as any);
        });

      // Se envían desordenadas [variant Z, variant A, variant M]
      const varZ = 'zzzzzzzz-zzzz-4zzz-8zzz-zzzzzzzzzzzz';
      const varA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const varM = 'mmmmmmmm-mmmm-4mmm-8mmm-mmmmmmmmmmmm';

      await service.reserveMultipleVariantStocks([
        {
          orderId: '11111111-1111-4111-8111-111111111111',
          productId,
          variantId: varZ,
          quantity: 1,
          expiresAt: new Date(Date.now() + 600000),
        },
        {
          orderId: '11111111-1111-4111-8111-111111111111',
          productId,
          variantId: varA,
          quantity: 1,
          expiresAt: new Date(Date.now() + 600000),
        },
        {
          orderId: '11111111-1111-4111-8111-111111111111',
          productId,
          variantId: varM,
          quantity: 1,
          expiresAt: new Date(Date.now() + 600000),
        },
      ]);

      // Los locks deben haberse adquirido en orden estrictamente ascendente [A, M, Z]
      expect(lockAcquisitionOrder).toEqual([varA, varM, varZ]);
    });
  });
});
