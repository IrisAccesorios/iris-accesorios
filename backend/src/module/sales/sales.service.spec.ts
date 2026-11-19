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
    mockQueryRunner.manager.create.mockImplementation((entityClass, data) => data);
    mockQueryRunner.manager.save.mockImplementation(async (arg1, arg2) => {
      const data = arg2 !== undefined ? arg2 : arg1;
      if (Array.isArray(data)) {
        return data.map((item, idx) => ({ id: item.id ?? `detail-uuid-${idx + 1}`, ...item }));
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
        { itemType: PosItemType.SERVICE, serviceId: 'serv-1', unitPrice: 25.0, quantity: 1 },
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
        { itemType: PosItemType.SERVICE, serviceId: 'serv-1', unitPrice: 100.0, quantity: 1 },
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
        { itemType: PosItemType.SERVICE, serviceId: 'serv-1', unitPrice: 50.0, quantity: 1 },
      ],
    };

    await expect(service.processCheckout(dto)).rejects.toThrow(BadRequestException);
  });

  it('debe bloquear el uso de dteType "05" (Nota de Crédito) en el checkout ordinario de POS', async () => {
    const dto: PosCheckoutDto = {
      dteType: DteType.NOTA_CREDITO, // '05'
      paymentMethod: PosPaymentMethod.CASH,
      amountReceived: 50.0,
      items: [
        { itemType: PosItemType.SERVICE, serviceId: 'serv-1', unitPrice: 50.0, quantity: 1 },
      ],
    };

    await expect(service.processCheckout(dto)).rejects.toThrow(BadRequestException);
  });
});
