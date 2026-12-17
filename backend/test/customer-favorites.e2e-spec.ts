/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Customer } from '../src/module/customers/entities/customer.entity';
import { CustomerFavorite } from '../src/module/customers/entities/customer-favorite.entity';
import { Product } from '../src/module/products/entities/product.entity';
import { Inventory } from '../src/module/inventory/entities/inventory.entity';
import { InventoryDetail } from '../src/module/inventory/entities/inventory-detail.entity';
import { ProductStatus } from '../src/module/products/enums/product-status.enum';
import { InventoryStatus } from '../src/module/inventory/enums/inventory-status.enum';

/**
 * BE-FIX-FAV-14: Suite de contratos de prueba e2e de favoritos.
 * Criterio de Aceptación:
 * "Nunca se marca agotado por ausencia de relaciones ORM requeridas."
 */
describe('Customer Favorites End-to-End Contracts (e2e)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let configService: ConfigService;
  let customerRepo: Repository<Customer>;
  let favoriteRepo: Repository<CustomerFavorite>;
  let productRepo: Repository<Product>;
  let inventoryRepo: Repository<Inventory>;
  let inventoryDetailRepo: Repository<InventoryDetail>;

  let tokenCustomerA: string;
  let tokenCustomerB: string;

  let customerA: Customer;
  let customerB: Customer;

  let productOutOfStock: Product;
  let productReserved: Product;
  let productVariantsPositive: Product;

  let inv1Id: string;
  let inv2Id: string;
  let inv3Id: string;

  let favoriteAId: string;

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
    customerRepo = app.get(getRepositoryToken(Customer));
    favoriteRepo = app.get(getRepositoryToken(CustomerFavorite));
    productRepo = app.get(getRepositoryToken(Product));
    inventoryRepo = app.get(getRepositoryToken(Inventory));
    inventoryDetailRepo = app.get(getRepositoryToken(InventoryDetail));

    const secret = configService.get<string>('JWT_SECRET') || 'default_secret';
    const timestamp = Date.now();

    // 1. Crear Clientes de Prueba
    customerA = await customerRepo.save(
      customerRepo.create({
        fullName: 'Cliente A (Fav E2E)',
        email: `fav_a_${timestamp}@e2e.test`,
        dui: `${String(Math.floor(10000000 + Math.random() * 89999999))}-1`,
        phone: `+5037${String(Math.floor(1000000 + Math.random() * 8999999))}`,
        passwordHash: 'hash_test_123',
        isActive: true,
      }),
    );

    customerB = await customerRepo.save(
      customerRepo.create({
        fullName: 'Cliente B (Fav E2E)',
        email: `fav_b_${timestamp}@e2e.test`,
        dui: `${String(Math.floor(10000000 + Math.random() * 89999999))}-2`,
        phone: `+5037${String(Math.floor(1000000 + Math.random() * 8999999))}`,
        passwordHash: 'hash_test_123',
        isActive: true,
      }),
    );

    tokenCustomerA = jwtService.sign(
      { sub: customerA.id, email: customerA.email, type: 'access' },
      { secret },
    );

    tokenCustomerB = jwtService.sign(
      { sub: customerB.id, email: customerB.email, type: 'access' },
      { secret },
    );

    // 2. Crear Producto 1: Agotado Físico (stock = 0, reserved = 0)
    const inv1 = await inventoryRepo.save(
      inventoryRepo.create({
        productName: `Zapato Agotado ${timestamp}`,
        brand: 'TestBrand',
        stock: 0,
        reserved: 0,
        status: InventoryStatus.ACTIVE,
      }),
    );
    inv1Id = inv1.id;
    productOutOfStock = await productRepo.save(
      productRepo.create({
        commercialName: `Zapato Agotado ${timestamp}`,
        salePrice: 45.0,
        inventoryId: inv1.id,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      }),
    );

    // 3. Crear Producto 2: Totalmente Reservado (stock = 5, reserved = 5 -> neto 0)
    const inv2 = await inventoryRepo.save(
      inventoryRepo.create({
        productName: `Zapato Reservado ${timestamp}`,
        brand: 'TestBrand',
        stock: 5,
        reserved: 5,
        status: InventoryStatus.ACTIVE,
      }),
    );
    inv2Id = inv2.id;
    productReserved = await productRepo.save(
      productRepo.create({
        commercialName: `Zapato Reservado ${timestamp}`,
        salePrice: 60.0,
        inventoryId: inv2.id,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      }),
    );

    // 4. Crear Producto 3: Variante con físico positivo que anteriormente parecía cero
    // Inventory.stock = 0 a nivel de cabecera, pero tiene un InventoryDetail con stock = 10
    const inv3 = await inventoryRepo.save(
      inventoryRepo.create({
        productName: `Camisa Con Variantes ${timestamp}`,
        brand: 'TestBrand',
        stock: 0,
        reserved: 0,
        status: InventoryStatus.ACTIVE,
      }),
    );
    inv3Id = inv3.id;
    await inventoryDetailRepo.save(
      inventoryDetailRepo.create({
        inventoryId: inv3.id,
        sku: `SKU-E2E-${timestamp}`,
        size: 'M',
        color: '#00FF00',
        stock: 10,
        unitCost: 15.0,
        minStock: 2,
      }),
    );
    productVariantsPositive = await productRepo.save(
      productRepo.create({
        commercialName: `Camisa Con Variantes ${timestamp}`,
        salePrice: 35.0,
        inventoryId: inv3.id,
        status: ProductStatus.ACTIVE,
        isPublished: true,
      }),
    );
  });

  afterAll(async () => {
    // Limpieza de datos creados
    try {
      if (customerA && customerB) {
        await favoriteRepo.delete({ customerId: customerA.id });
        await favoriteRepo.delete({ customerId: customerB.id });
      }
      if (productOutOfStock) await productRepo.delete(productOutOfStock.id);
      if (productReserved) await productRepo.delete(productReserved.id);
      if (productVariantsPositive)
        await productRepo.delete(productVariantsPositive.id);
      for (const invId of [inv1Id, inv2Id, inv3Id].filter(Boolean)) {
        await inventoryDetailRepo.delete({ inventoryId: invId });
        await inventoryRepo.delete(invId);
      }
      if (customerA) await customerRepo.delete(customerA.id);
      if (customerB) await customerRepo.delete(customerB.id);
    } catch {
      // Ignorar errores de limpieza
    }
    await app.close();
  });

  describe('Autenticación y Seguridad', () => {
    it('debe rechazar solicitudes a favoritos sin token de portador (401)', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/customers/me/favorites')
        .expect(401);

      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });
  });

  describe('Criterio de Aceptación: Nunca se marca agotado por ausencia de relaciones ORM requeridas', () => {
    it('04. debe proyectar IN_STOCK para variante con físico positivo que anteriormente parecía cero', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/customers/me/favorites')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({ productId: productVariantsPositive.id })
        .expect(201);

      const data = res.body.data;
      expect(data.favoriteId).toBeDefined();
      expect(data.product).toBeDefined();
      expect(data.product.id).toBe(productVariantsPositive.id);
      expect(data.product.availability).toBe('IN_STOCK');
      expect(data.product.inStock).toBe(true);
      expect(data.product.stockTotal).toBe(10);
      favoriteAId = data.favoriteId;
    });

    it('03. debe proyectar OUT_OF_STOCK para producto totalmente reservado (stock = 5, reserved = 5)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/customers/me/favorites')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({ productId: productReserved.id })
        .expect(201);

      const data = res.body.data;
      expect(data.favoriteId).toBeDefined();
      expect(data.product).toBeDefined();
      expect(data.product.id).toBe(productReserved.id);
      expect(data.product.availability).toBe('OUT_OF_STOCK');
      expect(data.product.inStock).toBe(false);
      expect(data.product.stockTotal).toBe(0);
    });

    it('03. debe proyectar OUT_OF_STOCK para producto agotado físicamente', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/customers/me/favorites')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({ productId: productOutOfStock.id })
        .expect(201);

      const data = res.body.data;
      expect(data.favoriteId).toBeDefined();
      expect(data.product).toBeDefined();
      expect(data.product.id).toBe(productOutOfStock.id);
      expect(data.product.availability).toBe('OUT_OF_STOCK');
      expect(data.product.inStock).toBe(false);
      expect(data.product.stockTotal).toBe(0);
    });
  });

  describe('Idempotencia, Whitelist y Listado Seguro', () => {
    it('05. Reintento de alta duplicada debe responder 201 de forma idempotente con el mismo ID', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/customers/me/favorites')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({ productId: productVariantsPositive.id })
        .expect(201);

      const data = res.body.data;
      expect(data.favoriteId).toBe(favoriteAId);
    });

    it('05. Listado debe paginar y cumplir whitelist estricta sin revelar costos ni proveedores', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/customers/me/favorites?limit=10')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .expect(200);

      const data = res.body.data;
      expect(data.items).toBeDefined();
      expect(data.items.length).toBeGreaterThanOrEqual(3);

      const itemPositive = data.items.find(
        (i: any) => i.product.id === productVariantsPositive.id,
      );
      expect(itemPositive).toBeDefined();
      expect(itemPositive.product.availability).toBe('IN_STOCK');
      expect(itemPositive.product.inStock).toBe(true);

      // Whitelist estricta: NO revelar costos, proveedores ni compra
      expect(itemPositive.product.unitCost).toBeUndefined();
      expect(itemPositive.product.supplier).toBeUndefined();
      expect(itemPositive.product.purchase).toBeUndefined();
      expect(itemPositive.product.cost).toBeUndefined();
    });
  });

  describe('Aislamiento entre Usuarios y Protección IDOR', () => {
    it('05. Cliente B NO debe ver favoritos de Cliente A en su listado', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/customers/me/favorites')
        .set('Authorization', `Bearer ${tokenCustomerB}`)
        .expect(200);

      const data = res.body.data;
      expect(data.items).toEqual([]);
      expect(data.total).toBe(0);
    });

    it('05. Cliente B NO debe poder eliminar el favorito de Cliente A por favoriteId (404 Not Found)', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/customers/me/favorites/${favoriteAId}`)
        .set('Authorization', `Bearer ${tokenCustomerB}`)
        .expect(404);

      expect(res.body.error.code).toBe('FAVORITE_NOT_FOUND');
    });

    it('05. Cliente B NO debe poder eliminar el favorito de Cliente A por productId (404 Not Found)', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/customers/me/favorites/${productVariantsPositive.id}`)
        .set('Authorization', `Bearer ${tokenCustomerB}`)
        .expect(404);

      expect(res.body.error.code).toBe('FAVORITE_NOT_FOUND');
    });

    it('05. Cliente A puede eliminar legítimamente su favorito', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/customers/me/favorites/${favoriteAId}`)
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .expect(200);

      expect(res.body.success).toBe(true);
    });

    it('05. Segundo intento de eliminación responde 404', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/customers/me/favorites/${favoriteAId}`)
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .expect(404);

      expect(res.body.error.code).toBe('FAVORITE_NOT_FOUND');
    });
  });

  describe('Conteo de Favoritos sin Desincronización', () => {
    it('debe reflejar conteo consistente derivado en endpoint público/autenticado', async () => {
      const res = await request(app.getHttpServer())
        .get(
          `/api/v1/customers/me/favorites/products/${productReserved.id}/count`,
        )
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .expect(200);

      const data = res.body.data;
      expect(data.productId).toBe(productReserved.id);
      expect(data.favoritesCount).toBe(1);
    });
  });
});
