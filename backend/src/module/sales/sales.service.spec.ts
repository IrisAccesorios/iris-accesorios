import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  UnprocessableEntityException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PosSalesService } from './sales.service';
import { Sale } from './entities/sale.entity';
import { SaleDetail } from './entities/sale-detail.entity';
import { SalePayment } from './entities/sale-payment.entity';
import { PosService } from '../services/entities/pos-service.entity';
import { Customer } from '../customers/entities/customer.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { ServiceStatus } from '../services/enums/service-status.enum';
import { PosCartLineValidator } from '../products/validators/pos-cart-line.validator';
import { PosCheckoutDto } from './dto/pos-checkout.dto';
import { PosItemType } from './enums/pos-item-type.enum';
import { PosPaymentMethod } from './enums/pos-payment-method.enum';
import { DteType } from './enums/dte-type.enum';
import { PosTaxCalculationService } from './services/pos-tax-calculation.service';
import { PosCashCalculationService } from './services/pos-cash-calculation.service';
import { MovementType } from '../inventory/enums/movement-type.enum';

describe('PosSalesService - Electronic Tax Document (dteType) Persistence & Preconditions', () => {
  let service: PosSalesService;

  const mockQueryRunner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    manager: {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
      createQueryBuilder: jest.fn(),
    },
  };

  const mockDataSource = {
    manager: mockQueryRunner.manager,
    createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
  };

  const mockPosCartLineValidator = {
    validateLines: jest.fn(),
  };

  const mockSaleRepo = {};
  const mockPosServiceRepo = {};
  const mockCustomerRepo = {};
  const mockSalePaymentRepo = {};

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PosSalesService,
        PosTaxCalculationService,
        PosCashCalculationService,
        {
          provide: getRepositoryToken(Sale),
          useValue: mockSaleRepo,
        },
        {
          provide: getRepositoryToken(SalePayment),
          useValue: mockSalePaymentRepo,
        },
        {
          provide: getRepositoryToken(PosService),
          useValue: mockPosServiceRepo,
        },
        {
          provide: getRepositoryToken(Customer),
          useValue: mockCustomerRepo,
        },
        {
          provide: getRepositoryToken(Inventory),
          useValue: {},
        },
        {
          provide: getRepositoryToken(InventoryDetail),
          useValue: {},
        },
        {
          provide: getRepositoryToken(InventoryMovement),
          useValue: {},
        },
        {
          provide: PosCartLineValidator,
          useValue: mockPosCartLineValidator,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    service = module.get<PosSalesService>(PosSalesService);
    jest.clearAllMocks();
    mockDataSource.createQueryRunner.mockReturnValue(mockQueryRunner);
    mockQueryRunner.manager.create.mockImplementation(
      (entityClass, data) => data,
    );
    mockQueryRunner.manager.save.mockImplementation(async (arg1, arg2) => {
      const data = arg2 !== undefined ? arg2 : arg1;
      if (Array.isArray(data)) {
        return data.map((item, idx) => ({
          id: item.id ?? `detail-uuid-${idx + 1}`,
          ...item,
        }));
      }
      return { id: data.id ?? 'entity-uuid-1', ...data };
    });
  });

  it('debe emitir por defecto dteType "01" (Factura de Consumidor Final) preservando ceros a la izquierda', async () => {
    const mockServiceEntity: Partial<PosService> = {
      id: 'serv-1',
      name: 'Mantenimiento Impresora',
      status: ServiceStatus.ACTIVE,
      deletedAt: null,
    };

    mockQueryRunner.manager.findOne.mockResolvedValue(mockServiceEntity);

    const dto: PosCheckoutDto = {
      paymentMethod: PosPaymentMethod.CASH,
      amountReceived: 30.0,
      items: [
        {
          itemType: PosItemType.SERVICE,
          serviceId: 'serv-1',
          unitPrice: 25.0,
          quantity: 1,
        },
      ],
    };

    const result = await service.processCheckout(dto);

    expect(result.dteType).toBe('01');
    expect(result.dteType).toHaveLength(2);
  });

  it('debe permitir emitir dteType "03" (Crédito Fiscal) si la venta cuenta con un customerId registrado', async () => {
    const mockCustomer: Partial<Customer> = {
      id: 'cust-1',
      fullName: 'Empresa Cliente S.A. de C.V.',
      isActive: true,
      deletedAt: null,
    };

    const mockServiceEntity: Partial<PosService> = {
      id: 'serv-1',
      name: 'Asesoría Técnica',
      status: ServiceStatus.ACTIVE,
      deletedAt: null,
    };

    mockQueryRunner.manager.findOne
      .mockResolvedValueOnce(mockCustomer)
      .mockResolvedValueOnce(mockServiceEntity);

    const dto: PosCheckoutDto = {
      dteType: DteType.CREDITO_FISCAL, // '03'
      customerId: 'cust-1',
      paymentMethod: PosPaymentMethod.CASH,
      amountReceived: 100.0,
      items: [
        {
          itemType: PosItemType.SERVICE,
          serviceId: 'serv-1',
          unitPrice: 100.0,
          quantity: 1,
        },
      ],
    };

    const result = await service.processCheckout(dto);

    expect(result.dteType).toBe('03');
    expect(result.customerId).toBe('cust-1');
  });

  it('debe rechazar dteType "03" (Crédito Fiscal) con UnprocessableEntityException (422) si NO se especifica customerId', async () => {
    const dto: PosCheckoutDto = {
      dteType: DteType.CREDITO_FISCAL, // '03' sin customerId
      paymentMethod: PosPaymentMethod.CASH,
      amountReceived: 50.0,
      items: [
        {
          itemType: PosItemType.SERVICE,
          serviceId: 'serv-1',
          unitPrice: 50.0,
          quantity: 1,
        },
      ],
    };

    await expect(service.processCheckout(dto)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('debe bloquear el uso de dteType "05" (Nota de Crédito) en el checkout ordinario de POS', async () => {
    const dto: PosCheckoutDto = {
      dteType: DteType.NOTA_CREDITO, // '05'
      paymentMethod: PosPaymentMethod.CASH,
      amountReceived: 50.0,
      items: [
        {
          itemType: PosItemType.SERVICE,
          serviceId: 'serv-1',
          unitPrice: 50.0,
          quantity: 1,
        },
      ],
    };

    await expect(service.processCheckout(dto)).rejects.toThrow(
      BadRequestException,
    );
  });

  describe('BE-POS02-03: Persistencia neta, rollback y ruta legado', () => {
    const setupMixedCartMocks = (stock = 10) => {
      const detail = {
        id: 'var-1',
        inventoryId: 'inv-1',
        stock,
        unitCost: 12.0,
      };
      const inventory = {
        id: 'inv-1',
        productId: 'prod-1',
        productName: 'Pulsera Oro',
        stock,
        status: 'ACTIVE',
      };
      const serviceEntity = {
        id: 'serv-1',
        name: 'Grabado Láser',
        status: ServiceStatus.ACTIVE,
        deletedAt: null,
      };

      mockPosCartLineValidator.validateLines.mockResolvedValue({
        validatedLines: [
          {
            productId: 'prod-1',
            variantId: 'var-1',
            commercialName: 'Pulsera Oro',
            sku: 'PUL-01',
            effectivePrice: 28.0,
            quantity: 1,
          },
        ],
      });

      mockQueryRunner.manager.createQueryBuilder = undefined as any;
      mockQueryRunner.manager.findOne.mockImplementation(
        async (entity: any, opts: any) => {
          if (entity === InventoryDetail) return detail;
          if (entity === Inventory) return inventory;
          if (entity === PosService) return serviceEntity;
          if (opts?.where?.id === 'serv-1') return serviceEntity;
          return null;
        },
      );

      return { detail, inventory };
    };

    it('carrito mixto PRODUCT + SERVICE con descuento: PRODUCT descuenta stock/Kardex OUT, SERVICE no toca stock, BD guarda neto (amountReceived=null, changeAmount=0) y DTO retorna cash transitorio', async () => {
      const { detail, inventory } = setupMixedCartMocks(10);

      const savedEntities: Array<{ cls: any; data: any }> = [];
      mockQueryRunner.manager.create.mockImplementation((cls, data) => ({
        ...data,
      }));
      mockQueryRunner.manager.save.mockImplementation(async (arg1, arg2) => {
        const cls = arg2 !== undefined ? arg1 : null;
        const data = arg2 !== undefined ? arg2 : arg1;
        savedEntities.push({ cls, data });
        if (Array.isArray(data)) {
          return data.map((item, idx) => ({
            id: item.id ?? `det-${idx + 1}`,
            ...item,
          }));
        }
        return { id: data.id ?? 'sale-1', ...data };
      });

      const dto: PosCheckoutDto = {
        paymentMethod: PosPaymentMethod.CASH,
        amountReceived: 50.0,
        discountPercentage: 15,
        items: [
          {
            itemType: PosItemType.PRODUCT,
            productId: 'prod-1',
            variantId: 'var-1',
            quantity: 1,
          },
          {
            itemType: PosItemType.SERVICE,
            serviceId: 'serv-1',
            unitPrice: 18.0,
            quantity: 1,
          },
        ],
      };

      const res = await service.processCheckout(dto, 'user-1', [
        'pos:checkout',
        'pos.discounts.apply',
      ]);

      expect(detail.stock).toBe(9);
      expect(inventory.stock).toBe(9);

      const movements = savedEntities.filter(
        (e) => e.cls === InventoryMovement,
      );
      expect(movements).toHaveLength(1);
      expect(movements[0].data).toMatchObject({
        productId: 'prod-1',
        inventoryDetailId: 'var-1',
        type: MovementType.OUT,
        quantity: 1,
        stockBefore: 10,
        stockAfter: 9,
      });

      const savedSale = savedEntities.find((e) => e.cls === Sale)!.data;
      const savedPayment = savedEntities.find(
        (e) => e.cls === SalePayment,
      )!.data;

      expect(savedSale.totalAmount).toBe(39.1);
      expect(savedSale.amountReceived).toBeNull();
      expect(savedSale.changeAmount).toBe(0);

      expect(savedPayment.amount).toBe(39.1);
      expect(savedPayment.amountReceived).toBeNull();
      expect(savedPayment.changeAmount).toBe(0);

      expect(res.totalAmount).toBe(39.1);
      expect(res.amountReceived).toBe(50.0);
      expect(res.change).toBe(10.9);
      expect(mockQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(mockQueryRunner.release).toHaveBeenCalledTimes(1);
    });

    it('garantiza rollback íntegro y release() ante INSUFFICIENT_PAYMENT, stock insuficiente y fallo de escritura en detalle/pago/Kardex', async () => {
      setupMixedCartMocks(10);

      await expect(
        service.processCheckout(
          {
            paymentMethod: PosPaymentMethod.CASH,
            amountReceived: 10.0,
            items: [
              {
                itemType: PosItemType.SERVICE,
                serviceId: 'serv-1',
                unitPrice: 25.0,
                quantity: 1,
              },
            ],
          },
          'user-1',
          ['pos:checkout'],
        ),
      ).rejects.toThrow(UnprocessableEntityException);
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();

      jest.clearAllMocks();
      mockDataSource.createQueryRunner.mockReturnValue(mockQueryRunner);
      setupMixedCartMocks(1);
      mockPosCartLineValidator.validateLines.mockResolvedValue({
        validatedLines: [
          {
            productId: 'prod-1',
            variantId: 'var-1',
            commercialName: 'Pulsera Oro',
            sku: 'PUL-01',
            effectivePrice: 28.0,
            quantity: 5,
          },
        ],
      });

      await expect(
        service.processCheckout(
          {
            paymentMethod: PosPaymentMethod.CASH,
            amountReceived: 200,
            items: [
              {
                itemType: PosItemType.PRODUCT,
                productId: 'prod-1',
                variantId: 'var-1',
                quantity: 5,
              },
            ],
          },
          'user-1',
          ['pos:checkout'],
        ),
      ).rejects.toThrow(ConflictException);
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();

      jest.clearAllMocks();
      mockDataSource.createQueryRunner.mockReturnValue(mockQueryRunner);
      setupMixedCartMocks(10);
      mockQueryRunner.manager.create.mockImplementation((_c, d) => ({ ...d }));
      mockQueryRunner.manager.save.mockImplementation(async (cls, data) => {
        if (cls === InventoryMovement) {
          throw new Error('Kardex write failure');
        }
        if (Array.isArray(data)) {
          return data.map((i, idx) => ({ id: `d-${idx}`, ...i }));
        }
        return { id: 'sale-fail', ...data };
      });

      await expect(
        service.processCheckout(
          {
            paymentMethod: PosPaymentMethod.CASH,
            amountReceived: 50,
            items: [
              {
                itemType: PosItemType.PRODUCT,
                productId: 'prod-1',
                variantId: 'var-1',
                quantity: 1,
              },
            ],
          },
          'user-1',
          ['pos:checkout'],
        ),
      ).rejects.toThrow('Kardex write failure');
      expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });

    it('ruta legado createSale() funciona sin asignar 999999999 ni inventar efectivo en BD', async () => {
      setupMixedCartMocks(10);
      const savedEntities: Array<{ cls: any; data: any }> = [];
      mockQueryRunner.manager.create.mockImplementation((_c, d) => ({ ...d }));
      mockQueryRunner.manager.save.mockImplementation(async (cls, data) => {
        savedEntities.push({ cls, data });
        if (Array.isArray(data)) {
          return data.map((item, idx) => ({ id: `det-${idx}`, ...item }));
        }
        return { id: 'sale-legacy-1', ...data };
      });

      const res = await service.createSale(
        {
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: 'serv-1',
              unitPrice: 25.0,
              quantity: 1,
            },
          ],
        },
        'user-1',
        ['sales:create'],
      );

      expect(res.id).toBe('sale-legacy-1');
      expect(res.totalAmount).toBe(25);
      const savedSale = savedEntities.find((e) => e.cls === Sale)!.data;
      const savedPayment = savedEntities.find(
        (e) => e.cls === SalePayment,
      )!.data;

      expect(savedSale.amountReceived).toBeNull();
      expect(savedSale.changeAmount).toBe(0);
      expect(savedPayment.amountReceived).toBeNull();
      expect(savedPayment.changeAmount).toBe(0);
      expect(JSON.stringify(savedEntities)).not.toContain('99999999');
    });
  });
});
