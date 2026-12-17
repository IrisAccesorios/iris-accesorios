import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { PosSalesController } from './pos-sales.controller';
import { PosSalesService } from './sales.service';
import { CreatePosSaleDto } from './dto/create-pos-sale.dto';
import { PosCheckoutDto } from './dto/pos-checkout.dto';
import { PosSaleResponseDto } from './dto/pos-sale-response.dto';
import { PosCheckoutResponseDto } from './dto/pos-checkout-response.dto';
import { PosItemType } from './enums/pos-item-type.enum';
import { PosPaymentMethod } from './enums/pos-payment-method.enum';
import { TaxClassification } from './enums/tax-classification.enum';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { REQUIRE_ANY_PERMISSION_KEY } from '../auth/decorators/permissions.decorator';
import { UsersService } from '../users/users.service';
import { PosDomainException } from './exceptions/pos-domain.exception';
import {
  AllExceptionsFilter,
  formatValidationErrors,
} from '../../common/filters/all-exceptions.filter';
import { ResponseInterceptor } from '../../common/interceptors/response.interceptor';

describe('PosSalesController', () => {
  let controller: PosSalesController;
  let service: PosSalesService;

  const mockSaleResponse: PosSaleResponseDto = {
    id: 'sale-uuid-1',
    saleNumber: 'SALE-1001',
    branchId: null,
    customerId: null,
    summary: {
      subtotal: 35.0,
      discount: 0.0,
      taxableBase: 30.97,
      taxIncluded: 4.03,
      exemptAmount: 0.0,
      nonSubjectAmount: 0.0,
      total: 35.0,
    },
    subtotalAmount: 35.0,
    discountPercentage: 0,
    discountAmount: 0,
    taxableBase: 30.97,
    taxIncluded: 4.03,
    totalAmount: 35.0,
    status: 'COMPLETED',
    createdAt: new Date(),
    details: [
      {
        id: 'det-1',
        itemType: PosItemType.SERVICE,
        productId: null,
        variantId: null,
        serviceId: 'serv-uuid-1',
        itemName: 'Mantenimiento Preventivo',
        sku: null,
        unitPrice: 35.0,
        quantity: 1,
        originalSubtotal: 35.0,
        discountAmount: 0,
        subtotal: 35.0,
        taxClassification: TaxClassification.TAXABLE,
        taxableBase: 30.97,
        taxIncluded: 4.03,
        notes: 'Notas de servicio',
        createdAt: new Date(),
      },
    ],
  };

  const mockCheckoutResponse: PosCheckoutResponseDto = {
    ...mockSaleResponse,
    paymentMethod: PosPaymentMethod.CASH,
    dteType: '01',
    amountReceived: 50.0,
    change: 15.0,
  };

  const mockPosSalesService = {
    createSale: jest.fn().mockResolvedValue(mockSaleResponse),
    processCheckout: jest.fn().mockResolvedValue(mockCheckoutResponse),
  };

  const mockUsersService = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PosSalesController],
      providers: [
        {
          provide: PosSalesService,
          useValue: mockPosSalesService,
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

    controller = module.get<PosSalesController>(PosSalesController);
    service = module.get<PosSalesService>(PosSalesService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('POST /api/v1/pos/sales', () => {
    it('debe procesar una venta POS con ítems de servicio y retornar el resumen del ticket', async () => {
      const dto: CreatePosSaleDto = {
        items: [
          {
            itemType: PosItemType.SERVICE,
            serviceId: 'serv-uuid-1',
            quantity: 1,
            notes: 'Notas de servicio',
          },
        ],
      };

      const mockUser = {
        id: 'user-uuid-1',
        permissions: ['pos.sales.create', 'pos.discounts.apply'],
      };
      const result = await controller.create(dto, mockUser);

      expect(result).toEqual({ data: mockSaleResponse });
      expect(service.createSale).toHaveBeenCalledWith(dto, 'user-uuid-1', [
        'pos.sales.create',
        'pos.discounts.apply',
      ]);
    });
  });

  describe('POST /api/v1/pos/sales/checkout', () => {
    it('debe orquestar el checkout completo en POS con pago en efectivo y cálculo de vuelto', async () => {
      const dto: PosCheckoutDto = {
        paymentMethod: PosPaymentMethod.CASH,
        amountReceived: 50.0,
        items: [
          {
            itemType: PosItemType.SERVICE,
            serviceId: 'serv-uuid-1',
            quantity: 1,
            notes: 'Notas de servicio',
          },
        ],
      };

      const mockUser = {
        id: 'user-uuid-1',
        permissions: ['pos.sales.create', 'pos.checkout.execute'],
      };
      const result = await controller.checkout(
        dto,
        undefined,
        undefined,
        mockUser,
      );

      expect(result).toEqual({ data: mockCheckoutResponse });
      expect(service.processCheckout).toHaveBeenCalledWith(
        dto,
        'user-uuid-1',
        ['pos.sales.create', 'pos.checkout.execute'],
        undefined,
      );
    });

    it('propaga 422 INSUFFICIENT_PAYMENT con total definitivo y amountReceived en details y rechaza campos prohibidos con 400', async () => {
      const moduleRef = await Test.createTestingModule({
        controllers: [PosSalesController],
        providers: [
          { provide: PosSalesService, useValue: mockPosSalesService },
          { provide: UsersService, useValue: mockUsersService },
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({
          canActivate: (ctx: any) => {
            const req = ctx.switchToHttp().getRequest();
            req.user = { id: 'user-uuid-1', permissions: ['pos:checkout'] };
            return true;
          },
        })
        .overrideGuard(PermissionsGuard)
        .useValue({ canActivate: () => true })
        .compile();

      const app = moduleRef.createNestApplication();
      app.setGlobalPrefix('api/v1');
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
          errorHttpStatusCode: HttpStatus.BAD_REQUEST,
          exceptionFactory: (errors) =>
            new BadRequestException({
              code: 'VALIDATION_ERROR',
              message: 'Los datos enviados no son válidos',
              details: formatValidationErrors(errors),
            }),
        }),
      );
      app.useGlobalInterceptors(new ResponseInterceptor());
      app.useGlobalFilters(new AllExceptionsFilter());
      await app.init();

      try {
        // 1. Campos prohibidos rechazados con 400 VALIDATION_ERROR
        const badFieldRes = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .send({
            paymentMethod: PosPaymentMethod.CASH,
            amountReceived: 50,
            totalAmount: 1,
            items: [
              {
                itemType: PosItemType.SERVICE,
                serviceId: '11111111-1111-4111-8111-111111111111',
                unitPrice: 25,
                quantity: 1,
              },
            ],
          })
          .expect(400);
        expect(badFieldRes.body.error.code).toBe('VALIDATION_ERROR');

        // 2. Coerción booleana rechazada con 400 VALIDATION_ERROR en amountReceived
        const boolRes = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .send({
            paymentMethod: PosPaymentMethod.CASH,
            amountReceived: true,
            items: [
              {
                itemType: PosItemType.SERVICE,
                serviceId: '11111111-1111-4111-8111-111111111111',
                unitPrice: 25,
                quantity: 1,
              },
            ],
          })
          .expect(400);
        expect(boolRes.body.error.code).toBe('VALIDATION_ERROR');
        expect(
          boolRes.body.error.details.some(
            (d: any) => d.field === 'amountReceived',
          ),
        ).toBe(true);

        // 3. CARD y TRANSFER sin amountReceived -> 201 con amountReceived: null y change: 0
        mockPosSalesService.processCheckout.mockResolvedValueOnce({
          ...mockCheckoutResponse,
          paymentMethod: PosPaymentMethod.CARD,
          amountReceived: null,
          change: 0,
        });
        const cardRes = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .send({
            paymentMethod: PosPaymentMethod.CARD,
            items: [
              {
                itemType: PosItemType.SERVICE,
                serviceId: '11111111-1111-4111-8111-111111111111',
                unitPrice: 25,
                quantity: 1,
              },
            ],
          })
          .expect(201);
        expect(cardRes.body.data.data.amountReceived).toBeNull();
        expect(cardRes.body.data.data.change).toBe(0);

        mockPosSalesService.processCheckout.mockResolvedValueOnce({
          ...mockCheckoutResponse,
          paymentMethod: PosPaymentMethod.TRANSFER,
          amountReceived: null,
          change: 0,
        });
        const transferRes = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .send({
            paymentMethod: PosPaymentMethod.TRANSFER,
            referenceNumber: 'TRF-2026-001',
            items: [
              {
                itemType: PosItemType.SERVICE,
                serviceId: '11111111-1111-4111-8111-111111111111',
                unitPrice: 25,
                quantity: 1,
              },
            ],
          })
          .expect(201);
        expect(transferRes.body.data.data.amountReceived).toBeNull();
        expect(transferRes.body.data.data.change).toBe(0);

        // 3b. Validación HTTP 400 VALIDATION_ERROR en amountReceived inválido para CASH
        for (const invalidAmount of [undefined, null, '', 'abc', -1, 10.123]) {
          const payload: Record<string, any> = {
            paymentMethod: PosPaymentMethod.CASH,
            items: [
              {
                itemType: PosItemType.SERVICE,
                serviceId: '11111111-1111-4111-8111-111111111111',
                unitPrice: 25,
                quantity: 1,
              },
            ],
          };
          if (invalidAmount !== undefined) {
            payload.amountReceived = invalidAmount;
          }
          const badCashRes = await request(app.getHttpServer())
            .post('/api/v1/pos/sales/checkout')
            .send(payload)
            .expect(400);
          expect(badCashRes.body.error.code).toBe('VALIDATION_ERROR');
          expect(
            badCashRes.body.error.details.some(
              (d: any) => d.field === 'amountReceived',
            ),
          ).toBe(true);
        }

        // 4. Propagación de 422 INSUFFICIENT_PAYMENT con total definitivo en details
        mockPosSalesService.processCheckout.mockRejectedValueOnce(
          PosDomainException.insufficientPayment(
            'El monto recibido ($17.49) es inferior al total a cobrar ($17.50)',
            { total: 17.5, amountReceived: 17.49 },
          ),
        );
        const insufRes = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .send({
            paymentMethod: PosPaymentMethod.CASH,
            amountReceived: 17.49,
            items: [
              {
                itemType: PosItemType.SERVICE,
                serviceId: '11111111-1111-4111-8111-111111111111',
                unitPrice: 17.5,
                quantity: 1,
              },
            ],
          })
          .expect(422);
        expect(insufRes.body.error.code).toBe('INSUFFICIENT_PAYMENT');
        expect(insufRes.body.error.details).toEqual([
          expect.objectContaining({
            field: 'amountReceived',
            total: 17.5,
            amountReceived: 17.49,
          }),
        ]);
      } finally {
        await app.close();
      }
    });

    it('verifica guards JwtAuthGuard, PermissionsGuard y permisos RequireAnyPermission(sales:create, pos:checkout)', async () => {
      const classGuards = Reflect.getMetadata('__guards__', PosSalesController);
      expect(classGuards).toEqual(
        expect.arrayContaining([JwtAuthGuard, PermissionsGuard]),
      );

      const permsMeta = Reflect.getMetadata(
        REQUIRE_ANY_PERMISSION_KEY,
        PosSalesController.prototype.checkout,
      );
      expect(permsMeta).toEqual(['sales:create', 'pos:checkout']);

      const moduleDenied = await Test.createTestingModule({
        controllers: [PosSalesController],
        providers: [
          { provide: PosSalesService, useValue: mockPosSalesService },
          { provide: UsersService, useValue: mockUsersService },
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({
          canActivate: () => {
            throw new UnauthorizedException('Token requerido');
          },
        })
        .overrideGuard(PermissionsGuard)
        .useValue({ canActivate: () => true })
        .compile();

      const app401 = moduleDenied.createNestApplication();
      await app401.init();
      try {
        await request(app401.getHttpServer())
          .post('/pos/sales/checkout')
          .send({})
          .expect(401);
      } finally {
        await app401.close();
      }

      const moduleForbidden = await Test.createTestingModule({
        controllers: [PosSalesController],
        providers: [
          { provide: PosSalesService, useValue: mockPosSalesService },
          { provide: UsersService, useValue: mockUsersService },
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(PermissionsGuard)
        .useValue({
          canActivate: () => {
            throw new ForbiddenException('Sin permisos');
          },
        })
        .compile();

      const app403 = moduleForbidden.createNestApplication();
      await app403.init();
      try {
        await request(app403.getHttpServer())
          .post('/pos/sales/checkout')
          .send({})
          .expect(403);
      } finally {
        await app403.close();
      }
    });
  });
});
