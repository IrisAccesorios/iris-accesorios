/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { Product } from '../src/module/products/entities/product.entity';
import { ProductStatus } from '../src/module/products/enums/product-status.enum';
import { Inventory } from '../src/module/inventory/entities/inventory.entity';
import { InventoryDetail } from '../src/module/inventory/entities/inventory-detail.entity';
import { PosService } from '../src/module/services/entities/pos-service.entity';
import { ServiceStatus } from '../src/module/services/enums/service-status.enum';
import { Customer } from '../src/module/customers/entities/customer.entity';
import { User } from '../src/module/users/entities/user.entity';
import { Role } from '../src/module/roles/entities/role.entity';
import { Sale } from '../src/module/sales/entities/sale.entity';
import { SaleDetail } from '../src/module/sales/entities/sale-detail.entity';
import { SalePayment } from '../src/module/sales/entities/sale-payment.entity';
import { PosItemType } from '../src/module/sales/enums/pos-item-type.enum';
import { PosPaymentMethod } from '../src/module/sales/enums/pos-payment-method.enum';
import { DteType } from '../src/module/sales/enums/dte-type.enum';
import { CheckoutIdempotency } from '../src/module/orders/entities/checkout-idempotency.entity';

describe('POS Module Integral Closure & Security (e2e)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let configService: ConfigService;
  let dataSource: DataSource;

  let productRepo: Repository<Product>;
  let inventoryRepo: Repository<Inventory>;
  let inventoryDetailRepo: Repository<InventoryDetail>;
  let serviceRepo: Repository<PosService>;
  let customerRepo: Repository<Customer>;
  let userRepo: Repository<User>;
  let roleRepo: Repository<Role>;
  let saleRepo: Repository<Sale>;
  let saleDetailRepo: Repository<SaleDetail>;
  let salePaymentRepo: Repository<SalePayment>;
  let idempotencyRepo: Repository<CheckoutIdempotency>;

  let cashierToken: string;
  let unauthorizedToken: string;

  let cashierUser: User;
  let unauthorizedUser: User;
  let testProduct: Product;
  let testInventoryDetail: InventoryDetail;
  let testService: PosService;
  let testCustomer: Customer;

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
    serviceRepo = app.get(getRepositoryToken(PosService));
    customerRepo = app.get(getRepositoryToken(Customer));
    userRepo = app.get(getRepositoryToken(User));
    roleRepo = app.get(getRepositoryToken(Role));
    saleRepo = app.get(getRepositoryToken(Sale));
    saleDetailRepo = app.get(getRepositoryToken(SaleDetail));
    salePaymentRepo = app.get(getRepositoryToken(SalePayment));
    idempotencyRepo = app.get(getRepositoryToken(CheckoutIdempotency));

    const secret = configService.get<string>('JWT_SECRET') || 'default_secret';
    const timestamp = Date.now();

    // Obtener o crear rol ADMIN para cajero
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

    // Crear Usuario Cajero con Rol ADMIN
    cashierUser = await userRepo.save(
      userRepo.create({
        username: `cajero_${timestamp}`,
        firstName: 'Cajero',
        lastName: 'E2E',
        email: `cajero_${timestamp}@e2e.pos`,
        passwordHash: 'hash_test',
        isActive: true,
        roles: [adminRole],
      }),
    );

    // Crear Usuario sin Permisos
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

    unauthorizedToken = jwtService.sign(
      {
        sub: unauthorizedUser.id,
        userId: unauthorizedUser.id,
        email: unauthorizedUser.email,
        tokenVersion: (unauthorizedUser as any).tokenVersion ?? 0,
      },
      { secret },
    );

    // Seed: Producto con Stock
    testProduct = await productRepo.save(
      productRepo.create({
        commercialName: `Producto POS Test ${timestamp}`,
        description: 'Descripción producto POS',
        salePrice: 28.0,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      }),
    );

    const testInventory = await inventoryRepo.save(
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
      }),
    );

    // Seed: Servicio POS Catálogo
    testService = await serviceRepo.save(
      serviceRepo.create({
        name: `Servicio POS Test ${timestamp}`,
        description: 'Servicio mantenimiento',
        price: 18.0,
        status: ServiceStatus.ACTIVE,
      }),
    );

    // Seed: Cliente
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
      if (testInventoryDetail) {
        await inventoryDetailRepo.delete({ inventoryId: testInventoryDetail.inventoryId });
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

  describe('2. Tax Rule Verification (13% IVA Included In-Depth)', () => {
    it('debe calcular exactamente Subtotal $46.00 con 15% desc (-$6.90) = $39.10 Total sin sumar IVA extra ni errores de redondeo', async () => {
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
            quantity: 1, // $28.00
          },
          {
            itemType: PosItemType.SERVICE,
            serviceId: testService.id,
            unitPrice: 18.0,
            quantity: 1, // $18.00
          },
        ],
      };

      const response = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send(checkoutPayload)
        .expect(201);

      const resData = response.body.data;
      expect(resData.subtotalAmount).toBe(46.0);
      expect(resData.discountAmount).toBe(6.9);
      expect(resData.totalAmount).toBe(39.1);
      expect(resData.taxableBase).toBe(34.6);
      expect(resData.taxIncluded).toBe(4.5);
      expect(resData.change).toBe(10.9);

      expect(resData.totalAmount).not.toBe(44.18);
      expect(resData.totalAmount).not.toBe(51.98);

      await salePaymentRepo.delete({ saleId: resData.id });
      await saleDetailRepo.delete({ saleId: resData.id });
      await saleRepo.delete({ id: resData.id });
    });
  });

  describe('3. Security, Authorization Matrix & Idempotency Key', () => {
    it('debe rechazar checkout sin token JWT con 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 50,
          items: [{ itemType: PosItemType.PRODUCT, productId: testProduct.id, quantity: 1 }],
        })
        .expect(401);
    });

    it('debe rechazar checkout sin permisos pos:checkout con 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${unauthorizedToken}`)
        .send({
          paymentMethod: PosPaymentMethod.CASH,
          amountReceived: 50,
          items: [{ itemType: PosItemType.PRODUCT, productId: testProduct.id, quantity: 1 }],
        })
        .expect(403);
    });

    it('debe retornar la respuesta cacheada en repetición de Idempotency-Key sin duplicar ventas ni movimientos', async () => {
      const idempotencyKey = '123e4567-e89b-12d3-a456-426614174099';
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

      const secondResponse = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .set('Idempotency-Key', idempotencyKey)
        .send(checkoutPayload)
        .expect(201);

      expect(secondResponse.body.data.id).toBe(firstSaleId);

      await salePaymentRepo.delete({ saleId: firstSaleId });
      await saleDetailRepo.delete({ saleId: firstSaleId });
      await saleRepo.delete({ id: firstSaleId });
      await idempotencyRepo.delete({ key: idempotencyKey });
    });
  });

  describe('4. Edge Cases & Controlled Error Catalog', () => {
    it('debe responder 409 Conflict cuando el stock es insuficiente', async () => {
      const payload = {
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
      };

      const response = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send(payload)
        .expect(409);

      expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
    });

    it('debe responder 400 Bad Request cuando el código de DTE es inválido', async () => {
      const payload = {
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
      };

      const response = await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send(payload)
        .expect(400);

      expect(response.body.error).toBeDefined();
    });
  });

  describe('5. Transactional Rollback Integrity', () => {
    it('debe realizar rollback completo ante falla transaccional sin dejar registros huérfanos', async () => {
      const initialSalesCount = await saleRepo.count();

      const invalidPayload = {
        paymentMethod: PosPaymentMethod.CASH,
        amountReceived: 50,
        items: [
          {
            itemType: PosItemType.PRODUCT,
            productId: testProduct.id,
            variantId: testInventoryDetail.id,
            quantity: 100000,
          },
        ],
      };

      await request(app.getHttpServer())
        .post('/api/v1/pos/sales/checkout')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send(invalidPayload)
        .expect(409);

      const finalSalesCount = await saleRepo.count();
      expect(finalSalesCount).toBe(initialSalesCount);
    });
  });
});
