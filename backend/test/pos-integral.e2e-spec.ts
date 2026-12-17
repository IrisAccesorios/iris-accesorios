/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  HttpStatus,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import {
  AllExceptionsFilter,
  formatValidationErrors,
} from '../src/common/filters/all-exceptions.filter';
import { Product } from '../src/module/products/entities/product.entity';
import { ProductStatus } from '../src/module/products/enums/product-status.enum';
import { Inventory } from '../src/module/inventory/entities/inventory.entity';
import { InventoryDetail } from '../src/module/inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../src/module/inventory/entities/inventory-movement.entity';
import { MovementType } from '../src/module/inventory/enums/movement-type.enum';
import { PosService } from '../src/module/services/entities/pos-service.entity';
import { ServiceStatus } from '../src/module/services/enums/service-status.enum';
import { Customer } from '../src/module/customers/entities/customer.entity';
import { User } from '../src/module/users/entities/user.entity';
import { UserModulePermission } from '../src/module/users/entities/user-module-permission.entity';
import { ModuleCode } from '../src/module/users/enums/module-code.enum';
import { Role } from '../src/module/roles/entities/role.entity';
import { Sale } from '../src/module/sales/entities/sale.entity';
import { SaleDetail } from '../src/module/sales/entities/sale-detail.entity';
import { SalePayment } from '../src/module/sales/entities/sale-payment.entity';
import { PosItemType } from '../src/module/sales/enums/pos-item-type.enum';
import { PosPaymentMethod } from '../src/module/sales/enums/pos-payment-method.enum';
import { DteType } from '../src/module/sales/enums/dte-type.enum';
import { PosSalesService } from '../src/module/sales/sales.service';
import { CheckoutIdempotency } from '../src/module/orders/entities/checkout-idempotency.entity';
import { CheckoutIdempotencyStatus } from '../src/module/orders/enums/checkout-idempotency-status.enum';

describe('POS Module Integral Closure & Security (e2e)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let configService: ConfigService;
  let dataSource: DataSource;

  let productRepo: Repository<Product>;
  let inventoryRepo: Repository<Inventory>;
  let inventoryDetailRepo: Repository<InventoryDetail>;
  let movementRepo: Repository<InventoryMovement>;
  let serviceRepo: Repository<PosService>;
  let customerRepo: Repository<Customer>;
  let userRepo: Repository<User>;
  let userModulePermissionRepo: Repository<UserModulePermission>;
  let roleRepo: Repository<Role>;
  let saleRepo: Repository<Sale>;
  let saleDetailRepo: Repository<SaleDetail>;
  let salePaymentRepo: Repository<SalePayment>;
  let idempotencyRepo: Repository<CheckoutIdempotency>;

  let cashierToken: string;
  let salesOnlyToken: string;
  let unauthorizedToken: string;

  let cashierUser: User;
  let salesOnlyUser: User;
  let unauthorizedUser: User;
  let testProduct: Product;
  let testInventory: Inventory;
  let testInventoryDetail: InventoryDetail;
  let testService: PosService;
  let testCustomer: Customer;

  const cleanupSaleAndMovements = async (
    saleId: string,
    idempotencyKey?: string,
  ) => {
    await movementRepo.delete({ referenceId: saleId });
    await salePaymentRepo.delete({ saleId });
    await saleDetailRepo.delete({ saleId });
    await saleRepo.delete({ id: saleId });
    if (idempotencyKey) {
      await idempotencyRepo.delete({ key: idempotencyKey });
    }
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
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
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    jwtService = app.get(JwtService);
    configService = app.get(ConfigService);
    dataSource = app.get(DataSource);

    productRepo = app.get(getRepositoryToken(Product));
    inventoryRepo = app.get(getRepositoryToken(Inventory));
    inventoryDetailRepo = app.get(getRepositoryToken(InventoryDetail));
    movementRepo = app.get(getRepositoryToken(InventoryMovement));
    serviceRepo = app.get(getRepositoryToken(PosService));
    customerRepo = app.get(getRepositoryToken(Customer));
    userRepo = app.get(getRepositoryToken(User));
    userModulePermissionRepo = app.get(
      getRepositoryToken(UserModulePermission),
    );
    roleRepo = app.get(getRepositoryToken(Role));
    saleRepo = app.get(getRepositoryToken(Sale));
    saleDetailRepo = app.get(getRepositoryToken(SaleDetail));
    salePaymentRepo = app.get(getRepositoryToken(SalePayment));
    idempotencyRepo = app.get(getRepositoryToken(CheckoutIdempotency));

    const secret = configService.get<string>('JWT_SECRET') || 'default_secret';
    const timestamp = Date.now();

    let adminRole = await roleRepo.findOne({ where: { name: 'ADMIN' } });
    if (!adminRole) {
      adminRole = await roleRepo.save(
        roleRepo.create({
          name: 'ADMIN',
          description: 'Administrador del sistema',
          isSystem: true,
        }),
      );
    }

    cashierUser = await userRepo.save(
      userRepo.create({
        username: `cajero_${timestamp}`,
        firstName: 'Cajero',
        lastName: 'E2E',
        email: `cajero_${timestamp}@e2e.pos`,
        passwordHash: 'hash_test',
        isActive: true,
        mustChangePassword: false,
        roles: [adminRole],
      }),
    );

    salesOnlyUser = await userRepo.save(
      userRepo.create({
        username: `ventas_${timestamp}`,
        firstName: 'Ventas',
        lastName: 'SinDescuento',
        email: `ventas_${timestamp}@e2e.pos`,
        passwordHash: 'hash_test',
        isActive: true,
        mustChangePassword: false,
        roles: [],
      }),
    );
    await userModulePermissionRepo.save(
      userModulePermissionRepo.create({
        userId: salesOnlyUser.id,
        moduleCode: ModuleCode.SALES,
      }),
    );

    unauthorizedUser = await userRepo.save(
      userRepo.create({
        username: `sinperm_${timestamp}`,
        firstName: 'SinPermiso',
        lastName: 'E2E',
        email: `sinpermiso_${timestamp}@e2e.pos`,
        passwordHash: 'hash_test',
        isActive: true,
        roles: [],
      }),
    );

    cashierToken = jwtService.sign(
      {
        sub: cashierUser.id,
        userId: cashierUser.id,
        email: cashierUser.email,
        tokenVersion: (cashierUser as any).tokenVersion ?? 0,
      },
      { secret },
    );

    salesOnlyToken = jwtService.sign(
      {
        sub: salesOnlyUser.id,
        userId: salesOnlyUser.id,
        email: salesOnlyUser.email,
        tokenVersion: (salesOnlyUser as any).tokenVersion ?? 0,
      },
      { secret },
    );

    unauthorizedToken = jwtService.sign(
      {
        sub: unauthorizedUser.id,
        userId: unauthorizedUser.id,
        email: unauthorizedUser.email,
        tokenVersion: (unauthorizedUser as any).tokenVersion ?? 0,
      },
      { secret },
    );

    testProduct = await productRepo.save(
      productRepo.create({
        commercialName: `Producto POS Test ${timestamp}`,
        description: 'Descripción producto POS',
        salePrice: 28.0,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      }),
    );

    testInventory = await inventoryRepo.save(
      inventoryRepo.create({
        productId: testProduct.id,
        productName: testProduct.commercialName,
        brand: 'Marca POS Test',
        stock: 50,
      }),
    );

    testProduct.inventoryId = testInventory.id;
    await productRepo.save(testProduct);

    testInventoryDetail = await inventoryDetailRepo.save(
      inventoryDetailRepo.create({
        inventoryId: testInventory.id,
        sku: `SKU-POS-${timestamp}`,
        color: '#0000FF',
        size: 'M',
        stock: 50,
        unitCost: 12.0,
      }),
    );

    testService = await serviceRepo.save(
      serviceRepo.create({
        name: `Servicio POS Test ${timestamp}`,
        description: 'Servicio mantenimiento',
        price: 18.0,
        status: ServiceStatus.ACTIVE,
      }),
    );

    testCustomer = await customerRepo.save(
      customerRepo.create({
        fullName: `Cliente POS ${timestamp}`,
        email: `clientepos_${timestamp}@e2e.test`,
        dui: `${String(Math.floor(10000000 + Math.random() * 89999999))}-1`,
        phone: `+5037${String(Math.floor(1000000 + Math.random() * 8999999))}`,
        passwordHash: 'hash_test_pos',
        isActive: true,
      }),
    );
  });

  afterAll(async () => {
    if (testProduct) {
      await movementRepo.delete({ productId: testProduct.id });
      if (testInventoryDetail) {
        await inventoryDetailRepo.delete({
          inventoryId: testInventoryDetail.inventoryId,
        });
      }
      await inventoryRepo.delete({ productId: testProduct.id });
      await productRepo.delete({ id: testProduct.id });
    }
    if (testService) {
      await serviceRepo.delete({ id: testService.id });
    }
    if (testCustomer) {
      await customerRepo.delete({ id: testCustomer.id });
    }
    if (cashierUser) {
      await dataSource.query('DELETE FROM notifications WHERE user_id = $1', [
        cashierUser.id,
      ]);
      await userRepo.delete({ id: cashierUser.id });
    }
    if (salesOnlyUser) {
      await userModulePermissionRepo.delete({ userId: salesOnlyUser.id });
      await dataSource.query('DELETE FROM notifications WHERE user_id = $1', [
        salesOnlyUser.id,
      ]);
      await userRepo.delete({ id: salesOnlyUser.id });
    }
    if (unauthorizedUser) {
      await dataSource.query('DELETE FROM notifications WHERE user_id = $1', [
        unauthorizedUser.id,
      ]);
      await userRepo.delete({ id: unauthorizedUser.id });
    }
    await app.close();
  });

  describe('1. POS Catalog Navigation & Service Management', () => {
    it('GET /api/v1/pos/products - debe obtener catálogo POS activo (200 OK)', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/pos/products')
        .set('Authorization', `Bearer ${cashierToken}`)
        .expect(200);

      expect(response.body).toBeDefined();
    });

    it('GET /api/v1/pos/products/:productId/variants - debe obtener matriz de variantes y stock (200 OK)', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/pos/products/${testProduct.id}/variants`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .expect(200);

      expect(response.body).toBeDefined();
    });

    it('GET /api/v1/pos/services - debe obtener catálogo de servicios activos (200 OK)', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/pos/services')
        .set('Authorization', `Bearer ${cashierToken}`)
        .expect(200);

      expect(response.body).toBeDefined();
    });

    it('POST /api/v1/pos/services - debe registrar un nuevo servicio de catálogo (201 Created)', async () => {
      const serviceDto = {
        name: `Servicio Creado E2E ${Date.now()}`,
        description: 'Descripción de prueba E2E',
      };

      const response = await request(app.getHttpServer())
        .post('/api/v1/pos/services')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send(serviceDto)
        .expect(201);

      expect(response.body.data.name).toBe(serviceDto.name);

      await serviceRepo.delete({ id: response.body.data.id });
    });
  });

  describe('2. Escenarios 1..5: Motor Tributario, Efectivo Exacto/Vuelto/Insuficiente y Cambio de Total', () => {
    it('Escenario 1: carrito mixto PRODUCT ($28) + SERVICE ($18) con 15% desc -> total $39.10, IVA $4.50 y stock/kardex solo en PRODUCT', async () => {
      const checkoutPayload = {
        customerId: testCustomer.id,
        discountPercentage: 15,
        paymentMethod: PosPaymentMethod.CASH,
        amountReceived: 50.0,
        dteType: DteType.FACTURA,
        items: [
          {
            itemType: PosItemType.PRODUCT,
            productId: testProduct.id,
            variantId: testInventoryDetail.id,
            quantity: 1,
          },
          {
            itemType: PosItemType.SERVICE,
            serviceId: testService.id,
            unitPrice: 18.0,
            quantity: 1,
          },
        ],
      };

      const response = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send(checkoutPayload)
        .expect(201);

      const resData = response.body.data;
      try {
        expect(resData.status).toBe('COMPLETED');
        expect(resData.subtotalAmount).toBe(46.0);
        expect(resData.discountAmount).toBe(6.9);
        expect(resData.totalAmount).toBe(39.1);
        expect(resData.summary.total).toBe(39.1);
        expect(resData.taxableBase).toBe(34.6);
        expect(resData.taxIncluded).toBe(4.5);
        expect(resData.amountReceived).toBe(50.0);
        expect(resData.change).toBe(10.9);
        expect(resData.totalAmount).not.toBe(44.18);
        expect(resData.totalAmount).not.toBe(51.98);

        const updatedDetail = await inventoryDetailRepo.findOneByOrFail({
          id: testInventoryDetail.id,
        });
        expect(Number(updatedDetail.stock)).toBe(49);

        const movements = await movementRepo.find({
          where: { referenceId: resData.id },
        });
        expect(movements).toHaveLength(1);
        expect(movements[0].type).toBe(MovementType.OUT);
        expect(movements[0].productId).toBe(testProduct.id);

        const persistedSale = await saleRepo.findOneByOrFail({
          id: resData.id,
        });
        const persistedPayments = await salePaymentRepo.find({
          where: { saleId: resData.id },
        });
        expect(persistedSale.amountReceived).toBeNull();
        expect(Number(persistedSale.changeAmount)).toBe(0);
        expect(persistedPayments).toHaveLength(1);
        expect(Number(persistedPayments[0].amount)).toBe(39.1);
        expect(persistedPayments[0].amountReceived).toBeNull();
        expect(Number(persistedPayments[0].changeAmount)).toBe(0);
      } finally {
        await cleanupSaleAndMovements(resData.id);
        await inventoryDetailRepo.update(
          { id: testInventoryDetail.id },
          { stock: 50 },
        );
        await inventoryRepo.update({ id: testInventory.id }, { stock: 50 });
      }
    });

    it('Escenario 2: efectivo exacto ($17.50 recibido para $17.50) -> 201 COMPLETED, summary.total 17.50, change 0', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 17.5,
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 17.5,
              quantity: 1,
            },
          ],
        })
        .expect(201);

      const resData = response.body.data;
      try {
        expect(resData.status).toBe('COMPLETED');
        expect(resData.summary.total).toBe(17.5);
        expect(resData.totalAmount).toBe(17.5);
        expect(resData.amountReceived).toBe(17.5);
        expect(resData.change).toBe(0);
      } finally {
        await cleanupSaleAndMovements(resData.id);
      }
    });

    it('Escenario 3: efectivo con vuelto ($20.00 recibido para $17.50) -> 201 totalAmount 17.50, amountReceived 20, change 2.50', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 20.0,
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 17.5,
              quantity: 1,
            },
          ],
        })
        .expect(201);

      const resData = response.body.data;
      try {
        expect(resData.totalAmount).toBe(17.5);
        expect(resData.amountReceived).toBe(20);
        expect(resData.change).toBe(2.5);
      } finally {
        await cleanupSaleAndMovements(resData.id);
      }
    });

    it('Escenario 4: efectivo insuficiente ($17.49 para $17.50) -> 422 INSUFFICIENT_PAYMENT sin ventas, pagos ni movimientos en BD', async () => {
      const salesBefore = await saleRepo.count();
      const paymentsBefore = await salePaymentRepo.count();
      const movementsBefore = await movementRepo.count();

      const response = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 17.49,
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 17.5,
              quantity: 1,
            },
          ],
        })
        .expect(422);

      expect(response.body.error.code).toBe('INSUFFICIENT_PAYMENT');
      expect(await saleRepo.count()).toBe(salesBefore);
      expect(await salePaymentRepo.count()).toBe(paymentsBefore);
      expect(await movementRepo.count()).toBe(movementsBefore);
    });

    it('Escenario 5: cambio de total entre cálculo local y checkout -> 422 si no alcanza y 201 con total definitivo si alcanza', async () => {
      await productRepo.update({ id: testProduct.id }, { salePrice: 35.0 });
      try {
        const failRes = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .set('Authorization', `Bearer ${cashierToken}`)
          .send({
            paymentMethod: PosPaymentMethod.CASH,
            amountReceived: 28.0,
            items: [
              {
                itemType: PosItemType.PRODUCT,
                productId: testProduct.id,
                variantId: testInventoryDetail.id,
                quantity: 1,
              },
            ],
          })
          .expect(422);

        expect(failRes.body.error.code).toBe('INSUFFICIENT_PAYMENT');
        expect(failRes.body.error.details).toEqual([
          expect.objectContaining({
            field: 'amountReceived',
            total: 35,
            amountReceived: 28,
          }),
        ]);

        const okRes = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .set('Authorization', `Bearer ${cashierToken}`)
          .send({
            paymentMethod: PosPaymentMethod.CASH,
            amountReceived: 40.0,
            items: [
              {
                itemType: PosItemType.PRODUCT,
                productId: testProduct.id,
                variantId: testInventoryDetail.id,
                quantity: 1,
              },
            ],
          })
          .expect(201);

        try {
          expect(okRes.body.data.totalAmount).toBe(35);
          expect(okRes.body.data.amountReceived).toBe(40);
          expect(okRes.body.data.change).toBe(5);
        } finally {
          await cleanupSaleAndMovements(okRes.body.data.id);
        }
      } finally {
        await productRepo.update({ id: testProduct.id }, { salePrice: 28.0 });
        await inventoryDetailRepo.update(
          { id: testInventoryDetail.id },
          { stock: 50 },
        );
        await inventoryRepo.update({ id: testInventory.id }, { stock: 50 });
      }
    });
  });

  describe('3. Escenario 6: CARD y TRANSFER sin amountReceived (neto, referencias, cliente y DTE)', () => {
    it('CARD y TRANSFER procesan total neto, amountReceived: null, change: 0 y preservan referencias/cliente/DTE', async () => {
      const cardRes = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          customerId: testCustomer.id,
          dteType: DteType.CREDITO_FISCAL,
          paymentMethod: PosPaymentMethod.CARD,
          cardLastFour: '4242',
          cardBrand: 'VISA',
          authCode: 'AUTH-POS-01',
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 18.0,
              quantity: 1,
            },
          ],
        })
        .expect(201);

      const cardSale = cardRes.body.data;
      try {
        expect(cardSale.paymentMethod).toBe(PosPaymentMethod.CARD);
        expect(cardSale.customerId).toBe(testCustomer.id);
        expect(cardSale.dteType).toBe(DteType.CREDITO_FISCAL);
        expect(cardSale.totalAmount).toBe(18);
        expect(cardSale.amountReceived).toBeNull();
        expect(cardSale.change).toBe(0);

        const cardPayment = await salePaymentRepo.findOneByOrFail({
          saleId: cardSale.id,
        });
        expect(cardPayment.paymentMethod).toBe(PosPaymentMethod.CARD);
        expect(Number(cardPayment.amount)).toBe(18);
        expect(cardPayment.amountReceived).toBeNull();
        expect(Number(cardPayment.changeAmount)).toBe(0);
        expect(cardPayment.cardLastFour).toBe('4242');
        expect(cardPayment.cardBrand).toBe('VISA');
        expect(cardPayment.authCode).toBe('AUTH-POS-01');
      } finally {
        await cleanupSaleAndMovements(cardSale.id);
      }

      const transferRes = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          customerId: testCustomer.id,
          dteType: DteType.FACTURA,
          paymentMethod: PosPaymentMethod.TRANSFER,
          referenceNumber: 'TRF-998877',
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 22.5,
              quantity: 1,
            },
          ],
        })
        .expect(201);

      const transferSale = transferRes.body.data;
      try {
        expect(transferSale.paymentMethod).toBe(PosPaymentMethod.TRANSFER);
        expect(transferSale.totalAmount).toBe(22.5);
        expect(transferSale.amountReceived).toBeNull();
        expect(transferSale.change).toBe(0);

        const transferPayment = await salePaymentRepo.findOneByOrFail({
          saleId: transferSale.id,
        });
        expect(transferPayment.paymentMethod).toBe(PosPaymentMethod.TRANSFER);
        expect(transferPayment.referenceNumber).toBe('TRF-998877');
        expect(transferPayment.amountReceived).toBeNull();
        expect(Number(transferPayment.changeAmount)).toBe(0);
      } finally {
        await cleanupSaleAndMovements(transferSale.id);
      }
    });
  });

  describe('4. Escenario 7: Validación HTTP, Seguridad, Rollback, Ruta Legado e Idempotencia', () => {
    it('rechaza con 400 VALIDATION_ERROR amountReceived inválido (ausente, null, vacío, texto, booleano, negativo, >2 decimales), campos prohibidos y DTE inválido', async () => {
      const invalidAmounts: unknown[] = [
        undefined,
        null,
        '',
        'abc',
        true,
        -5,
        10.123,
      ];
      for (const invalidAmount of invalidAmounts) {
        const payload: Record<string, unknown> = {
          paymentMethod: PosPaymentMethod.CASH,
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 18.0,
              quantity: 1,
            },
          ],
        };
        if (invalidAmount !== undefined) {
          payload.amountReceived = invalidAmount;
        }

        const res = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .set('Authorization', `Bearer ${cashierToken}`)
          .send(payload)
          .expect(400);

        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 50,
          totalAmount: 1,
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 18.0,
              quantity: 1,
            },
          ],
        })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 50,
          dteType: '99',
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 18.0,
              quantity: 1,
            },
          ],
        })
        .expect(400);
    });

    it('seguridad: 401 sin JWT, 403 sin permisos, 403 descuento no autorizado, 409 stock con rollback y ruta legado', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 50,
          items: [
            {
              itemType: PosItemType.PRODUCT,
              productId: testProduct.id,
              quantity: 1,
            },
          ],
        })
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${unauthorizedToken}`)
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 50,
          items: [
            {
              itemType: PosItemType.PRODUCT,
              productId: testProduct.id,
              quantity: 1,
            },
          ],
        })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${salesOnlyToken}`)
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 50,
          discountPercentage: 10,
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 18.0,
              quantity: 1,
            },
          ],
        })
        .expect(403);

      const salesBefore = await saleRepo.count();
      const stockRes = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 5000,
          items: [
            {
              itemType: PosItemType.PRODUCT,
              productId: testProduct.id,
              variantId: testInventoryDetail.id,
              quantity: 9999,
            },
          ],
        })
        .expect(409);

      expect(stockRes.body.error.code).toBe('INSUFFICIENT_STOCK');
      expect(await saleRepo.count()).toBe(salesBefore);

      const legacyRes = await request(app.getHttpServer())
        .post('/api/v1/pos/sales')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          items: [
            {
              itemType: PosItemType.SERVICE,
              serviceId: testService.id,
              unitPrice: 18.0,
              quantity: 1,
            },
          ],
        })
        .expect(201);

      const legacySaleId = legacyRes.body.data.id;
      try {
        const persistedLegacy = await saleRepo.findOneByOrFail({
          id: legacySaleId,
        });
        const persistedPayment = await salePaymentRepo.findOneByOrFail({
          saleId: legacySaleId,
        });
        expect(persistedLegacy.amountReceived).toBeNull();
        expect(Number(persistedLegacy.changeAmount)).toBe(0);
        expect(persistedPayment.amountReceived).toBeNull();
        expect(Number(persistedPayment.changeAmount)).toBe(0);
      } finally {
        await cleanupSaleAndMovements(legacySaleId);
      }
    });

    it('idempotencia: repetición, payload distinto (409), concurrencia PROCESSING (409) y saneamiento JSONB/BD', async () => {
      const idempotencyKey = '123e4567-e89b-42d3-a456-426614174099';
      const concurrentKey = '223e4567-e89b-42d3-a456-426614174099';
      const checkoutPayload = {
        paymentMethod: PosPaymentMethod.CASH,
        amountReceived: 100.0,
        dteType: DteType.FACTURA,
        items: [
          {
            itemType: PosItemType.SERVICE,
            serviceId: testService.id,
            unitPrice: 18.0,
            quantity: 1,
          },
        ],
      };

      const firstResponse = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .set('Idempotency-Key', idempotencyKey)
        .send(checkoutPayload)
        .expect(201);

      const firstSaleId = firstResponse.body.data.id;
      try {
        const secondResponse = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .set('Authorization', `Bearer ${cashierToken}`)
          .set('X-Idempotency-Key', idempotencyKey)
          .send(checkoutPayload)
          .expect(201);

        expect(secondResponse.body.data.id).toBe(firstSaleId);
        expect(secondResponse.body.data.amountReceived).toBe(100);
        expect(secondResponse.body.data.change).toBe(82);

        const conflictRes = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .set('Authorization', `Bearer ${cashierToken}`)
          .set('Idempotency-Key', idempotencyKey)
          .send({ ...checkoutPayload, amountReceived: 50.0 })
          .expect(409);

        expect(conflictRes.body.error.code).toBe('IDEMPOTENCY_CONFLICT');

        const idemRow = await idempotencyRepo.findOneByOrFail({
          key: idempotencyKey,
        });
        expect(idemRow.response).toBeDefined();
        expect(idemRow.response).not.toHaveProperty('amountReceived');
        expect(idemRow.response).not.toHaveProperty('change');

        const persistedSale = await saleRepo.findOneByOrFail({
          id: firstSaleId,
        });
        const persistedPayment = await salePaymentRepo.findOneByOrFail({
          saleId: firstSaleId,
        });
        expect(persistedSale.amountReceived).toBeNull();
        expect(Number(persistedSale.changeAmount)).toBe(0);
        expect(persistedPayment.amountReceived).toBeNull();
        expect(Number(persistedPayment.changeAmount)).toBe(0);

        await idempotencyRepo.save(
          idempotencyRepo.create({
            key: concurrentKey,
            requestHash: PosSalesService.buildPosRequestHash(
              checkoutPayload as any,
              cashierUser.id,
            ),
            source: null,
            cartSnapshot: {
              operation: 'POS_CHECKOUT',
              actorId: cashierUser.id,
            },
            status: CheckoutIdempotencyStatus.PROCESSING,
            expiresAt: new Date(Date.now() + 60000),
          }),
        );

        const procRes = await request(app.getHttpServer())
          .post('/api/v1/pos/sales/checkout')
          .set('Authorization', `Bearer ${cashierToken}`)
          .set('Idempotency-Key', concurrentKey)
          .send(checkoutPayload)
          .expect(409);

        expect(procRes.body.error.code).toBe('CHECKOUT_ALREADY_PROCESSING');
      } finally {
        await idempotencyRepo.delete({ key: concurrentKey });
        await cleanupSaleAndMovements(firstSaleId, idempotencyKey);
      }
    });
  });
});
