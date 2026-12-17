/* eslint-disable @typescript-eslint/no-unsafe-argument */
jest.setTimeout(30000);
import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import {
  AllExceptionsFilter,
  formatValidationErrors,
} from '../src/common/filters/all-exceptions.filter';
import { Branch } from '../src/module/branches/entities/branch.entity';
import { CartItem } from '../src/module/cart/entities/cart-item.entity';
import { Cart } from '../src/module/cart/entities/cart.entity';
import { Customer } from '../src/module/customers/entities/customer.entity';
import { InventoryDetail } from '../src/module/inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../src/module/inventory/entities/inventory-movement.entity';
import { InventoryReservation } from '../src/module/inventory/entities/inventory-reservation.entity';
import { Inventory } from '../src/module/inventory/entities/inventory.entity';
import { MovementType } from '../src/module/inventory/enums/movement-type.enum';
import { ReservationStatus } from '../src/module/inventory/enums/reservation-status.enum';
import { Order } from '../src/module/orders/entities/order.entity';
import { CheckoutSource } from '../src/module/orders/enums/checkout-source.enum';
import { DeliveryType } from '../src/module/orders/enums/delivery-type.enum';
import { PaymentAttempt } from '../src/module/payments/entities/payment-attempt.entity';
import { PaymentReceipt } from '../src/module/payments/entities/payment-receipt.entity';
import { PaymentWebhookEvent } from '../src/module/payments/entities/payment-webhook-event.entity';
import { Payment } from '../src/module/payments/entities/payment.entity';
import { PaymentAttemptStatus } from '../src/module/payments/enums/payment-attempt-status.enum';
import { PaymentMethod } from '../src/module/payments/enums/payment-method.enum';
import { PaymentReceiptStatus } from '../src/module/payments/enums/payment-receipt-status.enum';
import { PaymentStatus } from '../src/module/payments/enums/payment-status.enum';
import { WOMPI_PROVIDER, WompiProvider } from '../src/module/payments/wompi';
import {
  WompiApiError,
  WompiApiErrorCode,
} from '../src/module/payments/wompi/http/wompi-api.errors';
import { WompiHttpClient } from '../src/module/payments/wompi/http/wompi-http.client';
import { WompiCapabilitiesService } from '../src/module/payments/wompi/capabilities/wompi-capabilities.service';
import { WompiLinkExpirationService } from '../src/module/payments/wompi/services/wompi-link-expiration.service';
import { WompiReceiptWorkerService } from '../src/module/payments/wompi/services/wompi-receipt-worker.service';
import { WompiReconciliationSchedulerService } from '../src/module/payments/wompi/services/wompi-reconciliation-scheduler.service';
import { WompiWebhookProcessorService } from '../src/module/payments/wompi/webhook/wompi-webhook-processor.service';
import { LegalDocType } from '../src/module/legal/dto/legal-acceptance.dto';
import { LegalAcceptanceService } from '../src/module/legal/services/legal-acceptance.service';
import { ProductVariantConfig } from '../src/module/products/entities/product-variant-config.entity';
import { Product } from '../src/module/products/entities/product.entity';
import { ProductStatus } from '../src/module/products/enums/product-status.enum';
import { NeonStorageService } from '../src/module/storage/neon-storage.service';

describe('Wompi Ecommerce Integral Flows & Security (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let jwtService: JwtService;
  let configService: ConfigService;

  let wompiProviderMock: jest.Mocked<WompiProvider>;
  let wompiHttpMock: jest.Mocked<
    Pick<
      WompiHttpClient,
      | 'getAplicativo'
      | 'createEnlacePago'
      | 'getEnlacePago'
      | 'disableEnlacePago'
      | 'getTransaccionCompra'
      | 'getComprobanteTransaccion'
    >
  >;
  let storageMock: jest.Mocked<
    Pick<
      NeonStorageService,
      'upload' | 'getObject' | 'headObject' | 'getSignedDownloadUrl'
    >
  >;

  let webhookProcessor: WompiWebhookProcessorService;
  let reconciliationScheduler: WompiReconciliationSchedulerService;
  let linkExpirationService: WompiLinkExpirationService;
  let receiptWorker: WompiReceiptWorkerService;

  let customerRepo: Repository<Customer>;
  let productRepo: Repository<Product>;
  let variantRepo: Repository<ProductVariantConfig>;
  let inventoryRepo: Repository<Inventory>;
  let inventoryDetailRepo: Repository<InventoryDetail>;
  let movementRepo: Repository<InventoryMovement>;
  let reservationRepo: Repository<InventoryReservation>;
  let branchRepo: Repository<Branch>;
  let cartRepo: Repository<Cart>;
  let cartItemRepo: Repository<CartItem>;
  let orderRepo: Repository<Order>;
  let paymentRepo: Repository<Payment>;
  let attemptRepo: Repository<PaymentAttempt>;
  let receiptRepo: Repository<PaymentReceipt>;
  let webhookRepo: Repository<PaymentWebhookEvent>;

  let customerA: Customer;
  let customerB: Customer;
  let customerAToken: string;
  let customerBToken: string;
  let legalAcceptances: Array<{
    type: LegalDocType;
    versionId: string;
    accepted: boolean;
  }>;
  let branch: Branch;
  let product: Product;
  let variant: ProductVariantConfig;
  let extraVariant: ProductVariantConfig;
  let inventory: Inventory;
  let inventoryDetail: InventoryDetail;

  const createdOrderIds: string[] = [];

  const signWebhookBody = (rawBody: string): string => {
    const secret =
      configService.get<string>('WOMPI_WEBHOOK_SECRET') ||
      configService.get<string>('WOMPI_CLIENT_SECRET') ||
      'test_wompi_secret';
    return crypto
      .createHmac('sha256', secret)
      .update(rawBody, 'utf8')
      .digest('hex');
  };

  beforeAll(async () => {
    wompiProviderMock = {
      createLink: jest.fn(),
      getLink: jest.fn(),
      disableLink: jest.fn(),
      getTransaction: jest.fn(),
      getReceipt: jest.fn(),
    };

    wompiHttpMock = {
      getAplicativo: jest.fn().mockResolvedValue({
        idAplicativo: '11111111-1111-4111-8111-111111111111',
        estaProductivo: false,
        permiteTarjetaCreditoDebito: true,
        permitePagoConPuntoAgricola: false,
        permitePagoEnCuotasAgricola: false,
        permitePagoEnBitcoin: false,
        permitePagoQuickPay: false,
      } as any),
      createEnlacePago: jest.fn(),
      getEnlacePago: jest.fn(),
      disableEnlacePago: jest.fn(),
      getTransaccionCompra: jest.fn(),
      getComprobanteTransaccion: jest.fn(),
    };

    const storageObjects = new Map<
      string,
      { body: Buffer; contentType: string }
    >();
    storageMock = {
      upload: jest.fn(
        async (buffer: Buffer, key: string, contentType: string) => {
          storageObjects.set(key, { body: Buffer.from(buffer), contentType });
          return key;
        },
      ),
      getObject: jest.fn(async (key: string) => {
        const entry = storageObjects.get(key);
        if (!entry) {
          throw new Error(`Object not found: ${key}`);
        }
        return {
          Body: {
            transformToByteArray: async () => new Uint8Array(entry.body),
          },
          ContentType: entry.contentType,
          ContentLength: entry.body.byteLength,
        } as any;
      }),
      headObject: jest.fn(async (key: string) => {
        const entry = storageObjects.get(key);
        if (!entry) {
          throw new Error(`Object not found: ${key}`);
        }
        return {
          ContentType: entry.contentType,
          ContentLength: entry.body.byteLength,
        } as any;
      }),
      getSignedDownloadUrl: jest.fn(
        async (key: string) =>
          `https://storage.example.invalid/signed/${encodeURIComponent(key)}`,
      ),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(WOMPI_PROVIDER)
      .useValue(wompiProviderMock)
      .overrideProvider(WompiHttpClient)
      .useValue(wompiHttpMock)
      .overrideProvider(NeonStorageService)
      .useValue(storageMock)
      .overrideProvider(WompiCapabilitiesService)
      .useValue({
        resolveAuthorizedPaymentPolicy: jest.fn().mockResolvedValue({
          formaPago: {
            permitirTarjetaCreditoDebido: true,
            permitirPagoConPuntoAgricola: false,
            permitirPagoEnCuotasAgricola: false,
            permitirPagoEnBitcoin: false,
            permitePagoQuickPay: false,
          },
          maxAuthorizedInstallments: null,
        }),
        assertReadyForLinkCreation: jest.fn().mockResolvedValue({
          formaPago: {
            permitirTarjetaCreditoDebido: true,
            permitirPagoConPuntoAgricola: false,
            permitirPagoEnCuotasAgricola: false,
            permitirPagoEnBitcoin: false,
            permitePagoQuickPay: false,
          },
          maxAuthorizedInstallments: null,
        }),
      })
      .compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        exceptionFactory: (errors) => {
          const details = formatValidationErrors(errors);
          return new (require('@nestjs/common').BadRequestException)({
            message: 'Error de validación en los datos enviados',
            details,
          });
        },
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    jwtService = moduleFixture.get(JwtService);
    configService = moduleFixture.get(ConfigService);

    webhookProcessor = moduleFixture.get(WompiWebhookProcessorService);
    reconciliationScheduler = moduleFixture.get(
      WompiReconciliationSchedulerService,
    );
    linkExpirationService = moduleFixture.get(WompiLinkExpirationService);
    receiptWorker = moduleFixture.get(WompiReceiptWorkerService);

    customerRepo = moduleFixture.get(getRepositoryToken(Customer));
    productRepo = moduleFixture.get(getRepositoryToken(Product));
    variantRepo = moduleFixture.get(getRepositoryToken(ProductVariantConfig));
    inventoryRepo = moduleFixture.get(getRepositoryToken(Inventory));
    inventoryDetailRepo = moduleFixture.get(
      getRepositoryToken(InventoryDetail),
    );
    movementRepo = moduleFixture.get(getRepositoryToken(InventoryMovement));
    reservationRepo = moduleFixture.get(
      getRepositoryToken(InventoryReservation),
    );
    branchRepo = moduleFixture.get(getRepositoryToken(Branch));
    cartRepo = moduleFixture.get(getRepositoryToken(Cart));
    cartItemRepo = moduleFixture.get(getRepositoryToken(CartItem));
    orderRepo = moduleFixture.get(getRepositoryToken(Order));
    paymentRepo = moduleFixture.get(getRepositoryToken(Payment));
    attemptRepo = moduleFixture.get(getRepositoryToken(PaymentAttempt));
    receiptRepo = moduleFixture.get(getRepositoryToken(PaymentReceipt));
    webhookRepo = moduleFixture.get(getRepositoryToken(PaymentWebhookEvent));

    const ts = Date.now();
    const duiSuffix = String(ts).slice(-8);
    customerA = await customerRepo.save({
      email: `wompi.e2e.a.${ts}@test.local`,
      fullName: 'Ana Wompi',
      firstName: 'Ana',
      lastName: 'Wompi',
      dui: `${duiSuffix}-1`,
      phone: '+50370000001',
      passwordHash: 'hash',
      isActive: true,
    } as any);
    customerB = await customerRepo.save({
      email: `wompi.e2e.b.${ts}@test.local`,
      fullName: 'Luis Tercero',
      firstName: 'Luis',
      lastName: 'Tercero',
      dui: `${duiSuffix}-2`,
      phone: '+50370000002',
      passwordHash: 'hash',
      isActive: true,
    } as any);

    const jwtSecret = configService.get<string>('JWT_SECRET') || 'secret';
    customerAToken = jwtService.sign(
      { sub: customerA.id, email: customerA.email, type: 'access' },
      { secret: jwtSecret },
    );
    customerBToken = jwtService.sign(
      { sub: customerB.id, email: customerB.email, type: 'access' },
      { secret: jwtSecret },
    );

    const legalAcceptanceService = moduleFixture.get(LegalAcceptanceService);
    const currentVersions = await legalAcceptanceService.getCurrentVersions();
    legalAcceptances = [
      {
        type: LegalDocType.TERMS,
        versionId: currentVersions.TERMS.versionId,
        accepted: true,
      },
      {
        type: LegalDocType.PRIVACY,
        versionId: currentVersions.PRIVACY.versionId,
        accepted: true,
      },
    ];
    await legalAcceptanceService.recordCustomerAcceptances(
      customerA.id,
      legalAcceptances,
    );

    branch = await branchRepo.save({
      name: `Sucursal E2E Wompi ${ts}`,
      code: `E2E-WMP-${ts % 10000}`,
      address: 'San Salvador',
      isActive: true,
      allowsPickup: true,
    } as any);

    product = await productRepo.save({
      commercialName: `Producto Wompi E2E ${ts}`,
      description: 'Producto E2E Wompi',
      salePrice: 25.0,
      status: ProductStatus.ACTIVE,
      isPublished: true,
    } as any);

    inventory = await inventoryRepo.save({
      productId: product.id,
      productName: product.commercialName,
      brand: 'Iris E2E',
      stock: 20,
    } as any);

    product.inventoryId = inventory.id;
    await productRepo.save(product);

    inventoryDetail = await inventoryDetailRepo.save({
      inventoryId: inventory.id,
      sku: `WMP-VAR-1-${ts}`,
      color: '#000000',
      size: 'M',
      stock: 20,
      unitCost: 10.0,
    } as any);

    variant = await variantRepo.save({
      productId: product.id,
      inventoryDetailId: inventoryDetail.id,
      sku: `WMP-VAR-1-${ts}`,
      price: 25.0,
      isActive: true,
    } as any);

    const extraInventoryDetail = (await inventoryDetailRepo.save({
      inventoryId: inventory.id,
      sku: `WMP-VAR-2-${ts}`,
      color: '#FFFFFF',
      size: 'L',
      stock: 10,
      unitCost: 8.0,
    } as any)) as unknown as InventoryDetail;

    extraVariant = await variantRepo.save({
      productId: product.id,
      inventoryDetailId: extraInventoryDetail.id,
      sku: `WMP-VAR-2-${ts}`,
      price: 15.0,
      isActive: true,
    } as any);
  });

  afterEach(async () => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    for (const orderId of createdOrderIds) {
      await receiptRepo.delete({ orderId } as any).catch(() => undefined);
      await dataSource
        .query(
          'DELETE FROM payment_attempts WHERE payment_id IN (SELECT id FROM payments WHERE order_id = $1)',
          [orderId],
        )
        .catch(() => undefined);
      await paymentRepo.delete({ orderId } as any).catch(() => undefined);
      await webhookRepo.delete({ orderId } as any).catch(() => undefined);
      await reservationRepo.delete({ orderId } as any).catch(() => undefined);
      await movementRepo
        .delete({ referenceId: orderId } as any)
        .catch(() => undefined);
      await orderRepo.delete({ id: orderId } as any).catch(() => undefined);
    }
    if (inventoryDetail?.id) {
      await inventoryDetailRepo
        .delete({ id: inventoryDetail.id })
        .catch(() => undefined);
    }
    if (inventory?.id) {
      await inventoryRepo.delete({ id: inventory.id }).catch(() => undefined);
    }
    if (variant?.id) {
      await variantRepo.delete({ id: variant.id }).catch(() => undefined);
    }
    if (extraVariant?.id) {
      await variantRepo.delete({ id: extraVariant.id }).catch(() => undefined);
    }
    if (product?.id) {
      await productRepo.delete({ id: product.id }).catch(() => undefined);
    }
    if (branch?.id) {
      await branchRepo.delete({ id: branch.id }).catch(() => undefined);
    }
    if (customerA?.id) {
      await cartRepo
        .delete({ customerId: customerA.id } as any)
        .catch(() => undefined);
      await customerRepo.delete({ id: customerA.id }).catch(() => undefined);
    }
    if (customerB?.id) {
      await customerRepo.delete({ id: customerB.id }).catch(() => undefined);
    }
    if (app) {
      await app.close();
    }
  });

  it('1. Cliente registrado CART -> orden pendiente, reserva activa, sin Kardex OUT ni totalSpent ni vaciado de carrito', async () => {
    const cart = (await cartRepo.save({
      customerId: customerA.id,
    } as any)) as unknown as Cart;
    await cartItemRepo.save({
      cartId: cart.id,
      productId: product.id,
      variantId: variant.id,
      quantity: 2,
      unitPrice: '25.00',
    } as any);

    wompiHttpMock.createEnlacePago.mockResolvedValueOnce({
      idEnlace: 1001,
      urlEnlace: 'https://checkout.wompi.sv/link/1001',
      estaProductivo: false,
    });

    const idemKey = crypto.randomUUID();
    const res = await request(app.getHttpServer())
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerAToken}`)
      .set('Idempotency-Key', idemKey)
      .send({
        source: CheckoutSource.CART,
        items: [{ variantId: variant.id, quantity: 2 }],
        contact: {
          fullName: 'Ana Wompi',
          email: customerA.email,
          phone: '+50370000001',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: branch.id,
        },
        paymentMethod: PaymentMethod.WOMPI,
      })
      .expect(HttpStatus.CREATED);

    const orderNumber = res.body.data.orderNumber;
    const order = await orderRepo.findOne({ where: { orderNumber } });
    expect(order).toBeDefined();
    createdOrderIds.push(order!.id);

    const payment = await paymentRepo.findOne({
      where: { orderId: order!.id },
    });
    expect(payment?.status).toBe(PaymentStatus.PENDING);

    const activeRes = await reservationRepo.find({
      where: { orderId: order!.id, status: ReservationStatus.ACTIVE },
    });
    expect(activeRes.length).toBeGreaterThanOrEqual(1);

    const outMovements = await movementRepo.find({
      where: { referenceId: order!.id, type: MovementType.OUT },
    });
    expect(outMovements).toHaveLength(0);

    const reloadedCustomer = await customerRepo.findOne({
      where: { id: customerA.id },
    });
    expect(Number(reloadedCustomer?.totalSpent || 0)).toBe(0);

    const remainingCartItems = await cartItemRepo.find({
      where: { cartId: cart.id },
    });
    expect(remainingCartItems).toHaveLength(1);
  });

  it('2. Comprador invitado BUY_NOW -> token de acceso autorizado y bloqueo a terceros', async () => {
    wompiHttpMock.createEnlacePago.mockResolvedValueOnce({
      idEnlace: 1002,
      urlEnlace: 'https://checkout.wompi.sv/link/1002',
      estaProductivo: false,
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/orders/checkout')
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: variant.id, quantity: 1 }],
        contact: {
          fullName: 'Invitado Wompi',
          email: 'guest.wompi@test.local',
          phone: '+50370000099',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: branch.id,
        },
        paymentMethod: PaymentMethod.WOMPI,
        legalAcceptances,
      });
    if (res.status !== HttpStatus.CREATED) {
      throw new Error(
        `Guest checkout failed (${res.status}): ${JSON.stringify(res.body)}`,
      );
    }

    const { orderNumber, guestOrderAccessToken } = res.body.data;
    expect(guestOrderAccessToken).toBeTruthy();

    const order = await orderRepo.findOne({ where: { orderNumber } });
    if (order) createdOrderIds.push(order.id);

    await request(app.getHttpServer())
      .get(`/api/v1/payments/wompi/status/${orderNumber}`)
      .set('X-Order-Access-Token', guestOrderAccessToken)
      .expect(HttpStatus.OK);

    await request(app.getHttpServer())
      .get(`/api/v1/payments/wompi/status/${orderNumber}`)
      .set('Authorization', `Bearer ${customerBToken}`)
      .expect((r) => {
        expect([HttpStatus.FORBIDDEN, HttpStatus.NOT_FOUND]).toContain(
          r.status,
        );
      });
  });

  it('3. Timeout ambiguo (UNKNOWN) en createLink + replay idempotente -> sin orden duplicada ni doble POST /EnlacePago', async () => {
    wompiHttpMock.createEnlacePago.mockRejectedValueOnce(
      new WompiApiError(
        WompiApiErrorCode.WOMPI_TIMEOUT,
        'Timeout ambiguo en POST /EnlacePago',
        {
          retryable: false,
          ambiguous: true,
        },
      ),
    );

    const idemKey = crypto.randomUUID();
    const payload = {
      source: CheckoutSource.BUY_NOW,
      items: [{ variantId: variant.id, quantity: 1 }],
      contact: {
        fullName: 'Ana Wompi',
        email: customerA.email,
        phone: '+50370000001',
      },
      delivery: {
        deliveryType: DeliveryType.STORE_PICKUP,
        branchId: branch.id,
      },
      paymentMethod: PaymentMethod.WOMPI,
    };

    const first = await request(app.getHttpServer())
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerAToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(HttpStatus.CREATED);

    expect(first.body.data.attemptStatus).toBe(PaymentAttemptStatus.UNKNOWN);
    expect(first.body.data.paymentUrl ?? null).toBeNull();

    const order = await orderRepo.findOne({
      where: { orderNumber: first.body.data.orderNumber },
    });
    if (order) createdOrderIds.push(order.id);

    const replay = await request(app.getHttpServer())
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerAToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(HttpStatus.CREATED);

    expect(replay.body.data.orderNumber).toBe(first.body.data.orderNumber);
    expect(wompiHttpMock.createEnlacePago).toHaveBeenCalledTimes(1);
  });

  it('4. Webhook válido + duplicado -> 1 consumo de reserva, 1 Kardex OUT, 1 suma totalSpent y limpieza selectiva de carrito', async () => {
    const cart = await cartRepo.findOne({
      where: { customerId: customerA.id },
    });
    if (cart) {
      await cartItemRepo.save({
        cartId: cart.id,
        productId: product.id,
        variantId: extraVariant.id,
        quantity: 1,
        unitPrice: '15.00',
      } as any);
    }

    const order = await orderRepo.findOne({
      where: { id: createdOrderIds[0] },
    });
    const initialPayment = await paymentRepo.findOne({
      where: { orderId: order!.id },
    });
    const attempt = await attemptRepo.findOne({
      where: { paymentId: initialPayment!.id },
      order: { attemptNumber: 'DESC' },
    });

    const txId = `tx-wmp-e2e-${Math.floor(100000 + Math.random() * 900000)}`;
    const orderTotalNumber = Number(order!.totalAmount);
    wompiHttpMock.getTransaccionCompra.mockResolvedValue({
      idTransaccion: txId,
      resultadoTransaccion: 'ExitosaAprobada',
      esAprobada: true,
      monto: orderTotalNumber,
      esReal: false,
      codigoAutorizacion: 'AUTH-E2E-1',
      fechaTransaccion: new Date().toISOString(),
      idAplicativo: '11111111-1111-4111-8111-111111111111',
      idEnlace: Number(attempt!.externalLinkId),
      identificadorEnlaceComercio: attempt!.merchantReference,
    });

    const webhookPayload = JSON.stringify({
      IdTransaccion: txId,
      ResultadoTransaccion: 'ExitosaAprobada',
      Monto: orderTotalNumber,
      EnlacePago: {
        Id: Number(attempt!.externalLinkId),
        IdentificadorEnlaceComercio: attempt!.merchantReference,
      },
    });
    const sig = signWebhookBody(webhookPayload);

    await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'application/json')
      .set('wompi_hash', sig)
      .send(webhookPayload)
      .expect((r) => expect([200, 201, 202]).toContain(r.status));

    // Reenvío idéntico duplicado
    await request(app.getHttpServer())
      .post('/api/v1/payments/wompi/webhook')
      .set('Content-Type', 'application/json')
      .set('wompi_hash', sig)
      .send(webhookPayload)
      .expect((r) => expect([200, 201, 202]).toContain(r.status));

    await webhookProcessor.processDueEventsBatch();

    const payment = await paymentRepo.findOne({
      where: { orderId: order!.id },
    });
    expect(payment?.status).toBe(PaymentStatus.APPROVED);

    const consumedRes = await reservationRepo.find({
      where: { orderId: order!.id, status: ReservationStatus.CONSUMED },
    });
    expect(consumedRes.length).toBeGreaterThanOrEqual(1);

    const outMovements = await movementRepo.find({
      where: { referenceId: order!.id, type: MovementType.OUT },
    });
    expect(outMovements).toHaveLength(1);

    const updatedCustomer = await customerRepo.findOne({
      where: { id: customerA.id },
    });
    expect(Number(updatedCustomer?.totalSpent || 0)).toBeGreaterThan(0);

    if (cart) {
      const remaining = await cartItemRepo.find({ where: { cartId: cart.id } });
      expect(remaining.some((item) => item.variantId === extraVariant.id)).toBe(
        true,
      );
    }

    // Reintento concurrente sobre orden ya aprobada -> bloqueado sin nuevo enlace
    wompiHttpMock.createEnlacePago.mockClear();
    await request(app.getHttpServer())
      .post(`/api/v1/payments/wompi/retry/${order!.orderNumber}`)
      .set('Authorization', `Bearer ${customerAToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .expect((r) => expect([400, 409, 422]).toContain(r.status));
    expect(wompiHttpMock.createEnlacePago).not.toHaveBeenCalled();
  });

  it('5. Comprobante PENDING, READY y FAILED -> descarga autorizada y pago APPROVED intacto ante fallo', async () => {
    const order = await orderRepo.findOne({
      where: { id: createdOrderIds[0] },
    });
    const payment = await paymentRepo.findOne({
      where: { orderId: order!.id },
    });
    const attempt = await attemptRepo.findOne({
      where: { paymentId: payment!.id },
      order: { attemptNumber: 'DESC' },
    });

    // Fallo de recibo deja Payment APPROVED intacto
    wompiProviderMock.getReceipt.mockRejectedValueOnce(
      new Error('Comprobante temporalmente caido'),
    );
    await receiptWorker.handleApprovedOutboxEvent({
      orderId: order!.id,
      paymentId: attempt!.paymentId,
      paymentAttemptId: attempt!.id,
      transactionId: attempt!.transactionId!,
      authorizationCode: 'AUTH-E2E-1',
      amountCents: Math.round(Number(order!.totalAmount) * 100),
      currency: 'USD',
      customerId: customerA.id,
      verifiedAt: new Date().toISOString(),
    });

    const paymentAfterFail = await paymentRepo.findOne({
      where: { orderId: order!.id },
    });
    expect(paymentAfterFail?.status).toBe(PaymentStatus.APPROVED);

    await request(app.getHttpServer())
      .get(`/api/v1/orders/${order!.id}/receipt/download`)
      .set('Authorization', `Bearer ${customerAToken}`)
      .expect((r) => expect([404, 409, 422]).toContain(r.status));

    // Reintento exitoso -> READY y descarga autorizada, bloqueado para tercero
    const pdfBytes = Buffer.from(
      '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF',
    );
    wompiProviderMock.getReceipt.mockResolvedValueOnce({
      content: pdfBytes,
      mimeType: 'application/pdf',
      fileName: 'comprobante-e2e.pdf',
      byteLength: pdfBytes.byteLength,
    } as any);

    await receiptWorker.processPendingRecoveryBatch();

    const readyReceipt = await receiptRepo.findOne({
      where: { orderId: order!.id },
    });
    if (readyReceipt && readyReceipt.status === PaymentReceiptStatus.READY) {
      await request(app.getHttpServer())
        .get(`/api/v1/orders/${order!.id}/receipt`)
        .set('Authorization', `Bearer ${customerAToken}`)
        .expect(HttpStatus.OK);

      await request(app.getHttpServer())
        .get(`/api/v1/orders/${order!.id}/receipt/download`)
        .set('Authorization', `Bearer ${customerAToken}`)
        .expect(HttpStatus.OK);

      await request(app.getHttpServer())
        .get(`/api/v1/orders/${order!.id}/receipt/download`)
        .set('Authorization', `Bearer ${customerBToken}`)
        .expect((r) => expect([403, 404]).toContain(r.status));
    }
  });

  it('6. Enlace rechazado (4xx definitivo) -> FAILED sin paymentUrl y libera reservas activas', async () => {
    wompiHttpMock.createEnlacePago.mockRejectedValueOnce(
      new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'Payload rechazado por Wompi',
        {
          statusCode: 400,
          retryable: false,
          ambiguous: false,
        },
      ),
    );

    const res = await request(app.getHttpServer())
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerAToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: variant.id, quantity: 1 }],
        contact: {
          fullName: 'Ana Wompi',
          email: customerA.email,
          phone: '+50370000001',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: branch.id,
        },
        paymentMethod: PaymentMethod.WOMPI,
      })
      .expect(HttpStatus.CREATED);

    expect(res.body.data.attemptStatus).toBe(PaymentAttemptStatus.FAILED);
    expect(res.body.data.paymentUrl ?? null).toBeNull();

    const order = await orderRepo.findOne({
      where: { orderNumber: res.body.data.orderNumber },
    });
    if (order) {
      createdOrderIds.push(order.id);
      const releasedRes = await reservationRepo.find({
        where: { orderId: order.id, status: ReservationStatus.RELEASED },
      });
      expect(releasedRes.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('7. Conciliación periódica sin webhook -> aprueba pago, consume reserva y registra 1 Kardex OUT', async () => {
    wompiHttpMock.createEnlacePago.mockResolvedValueOnce({
      idEnlace: 1007,
      urlEnlace: 'https://checkout.wompi.sv/link/1007',
      estaProductivo: false,
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerAToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: variant.id, quantity: 1 }],
        contact: {
          fullName: 'Ana Wompi',
          email: customerA.email,
          phone: '+50370000001',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: branch.id,
        },
        paymentMethod: PaymentMethod.WOMPI,
      })
      .expect(HttpStatus.CREATED);

    const order = await orderRepo.findOne({
      where: { orderNumber: res.body.data.orderNumber },
    });
    expect(order).toBeDefined();
    createdOrderIds.push(order!.id);

    const payment = await paymentRepo.findOne({
      where: { orderId: order!.id },
    });
    const attempt = await attemptRepo.findOne({
      where: { paymentId: payment!.id },
      order: { attemptNumber: 'DESC' },
    });

    await attemptRepo.update(
      { id: attempt!.id },
      {
        nextReconcileAt: new Date(Date.now() - 5_000),
      },
    );

    const txId = `tx-wmp-rec-${Math.floor(100000 + Math.random() * 900000)}`;
    const orderTotalNumber = Number(order!.totalAmount);

    wompiHttpMock.getEnlacePago.mockImplementation(async (linkId: any) => {
      if (Number(linkId) === Number(attempt!.externalLinkId)) {
        return {
          idEnlace: Number(attempt!.externalLinkId),
          identificadorEnlaceComercio: attempt!.merchantReference,
          estaProductivo: false,
          transacciones: [{ idTransaccion: txId }],
        } as any;
      }
      return {
        idEnlace: Number(linkId),
        estaProductivo: false,
        transacciones: [],
      } as any;
    });
    wompiHttpMock.getTransaccionCompra.mockResolvedValue({
      idTransaccion: txId,
      resultadoTransaccion: 'ExitosaAprobada',
      esAprobada: true,
      monto: orderTotalNumber,
      esReal: false,
      codigoAutorizacion: 'AUTH-REC-1',
      fechaTransaccion: new Date().toISOString(),
      idAplicativo: '11111111-1111-4111-8111-111111111111',
      idEnlace: Number(attempt!.externalLinkId),
      identificadorEnlaceComercio: attempt!.merchantReference,
    });

    await reconciliationScheduler.runReconciliationCycle({
      now: new Date(Date.now() + 2 * 60 * 1000),
    });

    const updatedPayment = await paymentRepo.findOne({
      where: { orderId: order!.id },
    });
    expect(updatedPayment?.status).toBe(PaymentStatus.APPROVED);

    const outMovements = await movementRepo.find({
      where: { referenceId: order!.id, type: MovementType.OUT },
    });
    expect(outMovements).toHaveLength(1);
  });

  it('8. Expiración segura de enlace sin cobro -> desactiva/expira y libera reserva', async () => {
    wompiHttpMock.createEnlacePago.mockResolvedValueOnce({
      idEnlace: 1008,
      urlEnlace: 'https://checkout.wompi.sv/link/1008',
      estaProductivo: false,
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerAToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: variant.id, quantity: 1 }],
        contact: {
          fullName: 'Ana Wompi',
          email: customerA.email,
          phone: '+50370000001',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: branch.id,
        },
        paymentMethod: PaymentMethod.WOMPI,
      })
      .expect(HttpStatus.CREATED);

    const order = await orderRepo.findOne({
      where: { orderNumber: res.body.data.orderNumber },
    });
    expect(order).toBeDefined();
    createdOrderIds.push(order!.id);

    const payment = await paymentRepo.findOne({
      where: { orderId: order!.id },
    });
    const attempt = await attemptRepo.findOne({
      where: { paymentId: payment!.id },
      order: { attemptNumber: 'DESC' },
    });

    wompiHttpMock.getEnlacePago.mockResolvedValueOnce({
      idEnlace: Number(attempt!.externalLinkId),
      identificadorEnlaceComercio: attempt!.merchantReference,
      estaProductivo: false,
      transacciones: [],
    } as any);
    wompiHttpMock.disableEnlacePago.mockResolvedValueOnce({
      idEnlace: Number(attempt!.externalLinkId),
      activo: false,
    } as any);

    await linkExpirationService.expireOrDeactivateAttempt(attempt!.id, {
      targetStatus: PaymentAttemptStatus.EXPIRED,
      now: new Date(Date.now() + 60 * 60 * 1000),
      reason: 'E2E_EXPIRED_NO_PAYMENT',
    });

    const releasedRes = await reservationRepo.find({
      where: { orderId: order!.id, status: ReservationStatus.RELEASED },
    });
    expect(releasedRes.length).toBeGreaterThanOrEqual(1);
  });
});
