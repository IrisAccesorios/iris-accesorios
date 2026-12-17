import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  HttpStatus,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';
import { Supplier } from './entities/supplier.entity';
import { SupplierPurchase } from './entities/supplier-purchase.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuthorizationService } from '../auth/services/authorization.service';
import { AddFiscalFieldsToSuppliers1795700000000 } from '../../database/migrations/1795700000000-AddFiscalFieldsToSuppliers';

describe('Suppliers Module — FE-02 (Datos fiscales y semántica PATCH)', () => {
  const validSupplierId = '123e4567-e89b-12d3-a456-426614174000';
  let app: INestApplication;
  let service: SuppliersService;
  let supplierRepo: any;
  let purchaseRepo: any;
  let qbMock: any;

  beforeEach(async () => {
    qbMock = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };

    supplierRepo = {
      createQueryBuilder: jest.fn(() => qbMock),
      findOne: jest.fn(),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn(async (entity) => ({
        id: entity.id || validSupplierId,
        createdAt: entity.createdAt || new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-02T00:00:00.000Z'),
        ...entity,
      })),
      softRemove: jest.fn(async (entity) => entity),
    };

    purchaseRepo = {
      count: jest.fn().mockResolvedValue(0),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [SuppliersController],
      providers: [
        SuppliersService,
        { provide: getRepositoryToken(Supplier), useValue: supplierRepo },
        {
          provide: getRepositoryToken(SupplierPurchase),
          useValue: purchaseRepo,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    service = moduleRef.get<SuppliersService>(SuppliersService);
    app = moduleRef.createNestApplication();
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
            details: errors.map((e) => e.property),
          }),
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const client = () =>
    request(app.getHttpServer() as Parameters<typeof request>[0]);

  it('POST /suppliers crea proveedor con NRC, taxpayerType, NIT, economicActivity y normaliza teléfono SV (+503)', async () => {
    const res = await client()
      .post('/api/v1/suppliers')
      .send({
        name: '  Distribuidora Cuscatlán S.A. de C.V.  ',
        contactName: '  María López  ',
        phone: '  7594-3334  ',
        email: '  VENTAS@CUSCATLAN.SV  ',
        address: '  Col. Escalón #45  ',
        nrc: '  123456-7  ',
        taxpayerType: '  gran_contribuyente  ',
        nit: '  0614-290290-101-2  ',
        economicActivity: '  Venta al por mayor de accesorios  ',
      })
      .expect(201);

    expect(res.body).toEqual(
      expect.objectContaining({
        id: validSupplierId,
        name: 'Distribuidora Cuscatlán S.A. de C.V.',
        contactName: 'María López',
        phone: '+50375943334',
        email: 'ventas@cuscatlan.sv',
        address: 'Col. Escalón #45',
        nrc: '123456-7',
        taxpayerType: 'GRAN_CONTRIBUYENTE',
        nit: '0614-290290-101-2',
        economicActivity: 'Venta al por mayor de accesorios',
      }),
    );
  });

  it('GET /suppliers y GET /suppliers/:id son compatibles con registros antiguos sin campos fiscales (retornan null)', async () => {
    const legacyRow = {
      id: validSupplierId,
      name: 'Proveedor Histórico',
      contactName: undefined,
      phone: undefined,
      email: undefined,
      address: undefined,
      createdAt: new Date('2025-05-01T00:00:00.000Z'),
      updatedAt: new Date('2025-05-01T00:00:00.000Z'),
    } as Supplier;

    qbMock.getManyAndCount.mockResolvedValueOnce([[legacyRow], 1]);
    supplierRepo.findOne.mockResolvedValueOnce(legacyRow);

    const listRes = await client()
      .get('/api/v1/suppliers?search=100%25_hist')
      .expect(200);
    expect(listRes.body.data[0]).toEqual(
      expect.objectContaining({
        name: 'Proveedor Histórico',
        nrc: null,
        taxpayerType: null,
        nit: null,
        economicActivity: null,
      }),
    );
    expect(qbMock.where).toHaveBeenCalledWith(
      expect.stringContaining('supplier.nit ILIKE :search'),
      { search: '%100\\%\\_hist%' },
    );

    const detailRes = await client()
      .get(`/api/v1/suppliers/${validSupplierId}`)
      .expect(200);
    expect(detailRes.body.nrc).toBeNull();
    expect(detailRes.body.nit).toBeNull();
  });

  it('PATCH /suppliers/:id conserva campos undefined, limpia opcionales con null o vacío sin fallar en trim() y rechaza name=null con 400', async () => {
    const existing: Supplier = {
      id: validSupplierId,
      name: 'Accesorios Maya',
      contactName: 'Carlos Rivas',
      phone: '+50371234567',
      email: 'carlos@maya.sv',
      address: 'San Miguel',
      nrc: '98765-4',
      taxpayerType: 'MEDIANO_CONTRIBUYENTE',
      nit: '01234567-8',
      economicActivity: 'Comercio minorista',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      supplierPurchases: [],
      normalizePhone: jest.fn(),
    };

    supplierRepo.findOne.mockImplementation(async () => ({ ...existing }));

    const partialRes = await client()
      .patch(`/api/v1/suppliers/${validSupplierId}`)
      .send({
        nrc: null,
        nit: '   ',
        phone: '',
        economicActivity: 'Importación de joyería',
      })
      .expect(200);

    expect(partialRes.body).toEqual(
      expect.objectContaining({
        name: 'Accesorios Maya',
        contactName: 'Carlos Rivas',
        email: 'carlos@maya.sv',
        taxpayerType: 'MEDIANO_CONTRIBUYENTE',
        nrc: null,
        nit: null,
        phone: null,
        economicActivity: 'Importación de joyería',
      }),
    );

    await client()
      .patch(`/api/v1/suppliers/${validSupplierId}`)
      .send({ name: null })
      .expect(400);

    await client()
      .patch(`/api/v1/suppliers/${validSupplierId}`)
      .send({ name: '   ' })
      .expect(400);

    await expect(
      service.update(validSupplierId, { name: null as unknown as string }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rechaza con 400 formatos inválidos de NIT, NRC, taxpayerType, teléfono, email y nombre corto, y 409 en duplicado', async () => {
    const invalidPayloads = [
      { name: 'A' },
      { name: 'Proveedor Válido', nrc: 'ABC-123' },
      { name: 'Proveedor Válido', nit: '12345' },
      { name: 'Proveedor Válido', taxpayerType: 'TIPO_INEXISTENTE' },
      { name: 'Proveedor Válido', phone: '5555-1234' },
      { name: 'Proveedor Válido', email: 'correo-invalido' },
      { name: 'Proveedor Válido', economicActivity: 'X' },
    ];

    for (const payload of invalidPayloads) {
      await client().post('/api/v1/suppliers').send(payload).expect(400);
    }

    qbMock.getOne.mockResolvedValueOnce({
      id: 'dup-id',
      name: 'Proveedor Válido',
    });
    await expect(service.create({ name: 'Proveedor Válido' })).rejects.toThrow(
      ConflictException,
    );
  });

  it('migración AddFiscalFieldsToSuppliers1795700000000 es incremental y reversible', async () => {
    const queries: string[] = [];
    const qr = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
      }),
    };
    const migration = new AddFiscalFieldsToSuppliers1795700000000();

    await migration.up(qr as any);
    expect(queries[0]).toContain('ADD COLUMN IF NOT EXISTS "nrc"');
    expect(queries[0]).toContain('ADD COLUMN IF NOT EXISTS "taxpayer_type"');
    expect(queries[0]).toContain('ADD COLUMN IF NOT EXISTS "nit"');
    expect(queries[0]).toContain(
      'ADD COLUMN IF NOT EXISTS "economic_activity"',
    );

    await migration.down(qr as any);
    expect(queries[1]).toContain('DROP COLUMN IF EXISTS "nrc"');
    expect(queries[1]).toContain('DROP COLUMN IF EXISTS "nit"');
  });
});

describe('Suppliers Module — FE-03 (Acceso de lectura desde Compras)', () => {
  const validSupplierId = '123e4567-e89b-12d3-a456-426614174000';
  let app: INestApplication;
  let currentUser: Record<string, any> | null;
  let supplierRepo: any;
  let purchaseRepo: any;
  let qbMock: any;

  beforeEach(async () => {
    currentUser = null;
    qbMock = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
      getManyAndCount: jest.fn().mockResolvedValue([
        [
          {
            id: validSupplierId,
            name: 'Proveedor Compras',
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            updatedAt: new Date('2026-01-01T00:00:00.000Z'),
          },
        ],
        1,
      ]),
    };

    supplierRepo = {
      createQueryBuilder: jest.fn(() => qbMock),
      findOne: jest.fn().mockResolvedValue({
        id: validSupplierId,
        name: 'Proveedor Compras',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn(async (entity) => ({ id: validSupplierId, ...entity })),
      softRemove: jest.fn(async (entity) => entity),
    };

    purchaseRepo = { count: jest.fn().mockResolvedValue(0) };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [SuppliersController],
      providers: [
        SuppliersService,
        AuthorizationService,
        PermissionsGuard,
        { provide: getRepositoryToken(Supplier), useValue: supplierRepo },
        {
          provide: getRepositoryToken(SupplierPurchase),
          useValue: purchaseRepo,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          const req = context.switchToHttp().getRequest();
          req.user = currentUser;
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const client = () =>
    request(app.getHttpServer() as Parameters<typeof request>[0]);

  it('permite GET /suppliers y GET /suppliers/:id (200) a usuario con módulo Compras (purchases)', async () => {
    currentUser = {
      userId: 'u-purchases',
      roles: ['EMPLEADO'],
      modulePermissions: ['purchases'],
      isActive: true,
      tokenVersion: 1,
    };

    const listRes = await client()
      .get('/api/v1/suppliers?search=Proveedor')
      .expect(200);
    expect(listRes.body.data).toHaveLength(1);

    await client().get(`/api/v1/suppliers/${validSupplierId}`).expect(200);
  });

  it('bloquea con 403 mutaciones POST/PATCH/DELETE de proveedores para usuario solo con Compras', async () => {
    currentUser = {
      userId: 'u-purchases-only',
      roles: ['EMPLEADO'],
      modulePermissions: ['purchases'],
      isActive: true,
      tokenVersion: 1,
    };

    await client()
      .post('/api/v1/suppliers')
      .send({ name: 'Intento Escritura' })
      .expect(403);

    await client()
      .patch(`/api/v1/suppliers/${validSupplierId}`)
      .send({ name: 'Intento Edición' })
      .expect(403);

    await client().delete(`/api/v1/suppliers/${validSupplierId}`).expect(403);
  });

  it('bloquea con 403 lectura y escritura para usuario sin Compras ni Proveedores', async () => {
    currentUser = {
      userId: 'u-pos-only',
      roles: ['EMPLEADO'],
      modulePermissions: ['pos'],
      isActive: true,
      tokenVersion: 1,
    };

    await client().get('/api/v1/suppliers').expect(403);
    await client().get(`/api/v1/suppliers/${validSupplierId}`).expect(403);
    await client()
      .post('/api/v1/suppliers')
      .send({ name: 'Sin Permisos' })
      .expect(403);
  });
});
