import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { NotFoundException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ContentFooterService } from './content-footer.service';
import { ContentFooterConfig } from '../entities/content-footer-config.entity';
import { AuditService } from './audit.service';
import { UpdateFooterDto } from '../dto/update-footer.dto';
import { CurrentUserContext } from '../interfaces/user-context.interface';

describe('ContentFooterService (*.spec.ts)', () => {
  let service: ContentFooterService;
  let footerRepository: jest.Mocked<Partial<Repository<ContentFooterConfig>>>;
  let dataSource: jest.Mocked<Partial<DataSource>>;
  let auditService: jest.Mocked<Partial<AuditService>>;
  let mockQueryRunner: any;
  let mockQueryBuilder: any;

  const mockUserContext: CurrentUserContext = {
    userId: 'admin-uuid-1',
    email: 'admin@enterprise.com',
    ipAddress: '192.168.1.100',
    roles: ['ADMIN'],
  };

  const createMockFooter = (
    overrides?: Partial<ContentFooterConfig>,
  ): ContentFooterConfig => ({
    id: 'f007e400-e29b-41d4-a716-446655440000',
    singletonKey: 1,
    address: 'Av. Paseo de la Reforma 222, CDMX',
    email: 'info@enterprise.com',
    phone: '+52 55 5555 1234',
    facebookUrl: 'https://facebook.com/enterprise',
    instagramUrl: 'https://instagram.com/enterprise',
    tiktokUrl: 'https://tiktok.com/@enterprise',
    xUrl: 'https://x.com/enterprise',
    description: 'Líderes en transformación digital y consultoría.',
    createdAt: new Date('2026-09-01T00:00:00Z'),
    updatedAt: new Date('2026-09-02T00:00:00Z'),
    ...overrides,
  });

  beforeEach(async () => {
    mockQueryBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };

    mockQueryRunner = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager: {
        createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
        save: jest
          .fn()
          .mockImplementation((entityClass, entity) => Promise.resolve(entity)),
      },
    };

    dataSource = {
      createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
    };

    footerRepository = {
      findOne: jest.fn(),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContentFooterService,
        { provide: DataSource, useValue: dataSource },
        {
          provide: getRepositoryToken(ContentFooterConfig),
          useValue: footerRepository,
        },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<ContentFooterService>(ContentFooterService);
  });

  describe('getFooterAdmin', () => {
    it('debe retornar la configuración completa de admin cuando existe', async () => {
      const mockFooter = createMockFooter();
      (footerRepository.findOne as jest.Mock).mockResolvedValue(mockFooter);

      const result = await service.getFooterAdmin();

      expect(footerRepository.findOne).toHaveBeenCalledWith({
        where: { singletonKey: 1 },
      });
      expect(result.id).toBe(mockFooter.id);
      expect(result.singletonKey).toBe(1);
      expect(result.address).toBe(mockFooter.address);
      expect(result.email).toBe(mockFooter.email);
      expect(result.phone).toBe(mockFooter.phone);
      expect(result.facebookUrl).toBe(mockFooter.facebookUrl);
      expect(result.instagramUrl).toBe(mockFooter.instagramUrl);
      expect(result.tiktokUrl).toBe(mockFooter.tiktokUrl);
      expect(result.xUrl).toBe(mockFooter.xUrl);
      expect(result.description).toBe(mockFooter.description);
      expect(result.createdAt).toEqual(mockFooter.createdAt);
      expect(result.updatedAt).toEqual(mockFooter.updatedAt);
    });

    it('debe lanzar NotFoundException si no existe la fila singleton', async () => {
      (footerRepository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.getFooterAdmin()).rejects.toThrow(NotFoundException);
      await expect(service.getFooterAdmin()).rejects.toThrow(
        'Configuración de pie de página no encontrada',
      );
    });
  });

  describe('getFooterPublic', () => {
    it('debe retornar la configuración pública sin exponer campos internos', async () => {
      const mockFooter = createMockFooter();
      (footerRepository.findOne as jest.Mock).mockResolvedValue(mockFooter);

      const result = await service.getFooterPublic();

      expect(footerRepository.findOne).toHaveBeenCalledWith({
        where: { singletonKey: 1 },
      });
      expect(result.address).toBe(mockFooter.address);
      expect(result.email).toBe(mockFooter.email);
      expect(result.phone).toBe(mockFooter.phone);
      expect(result.facebookUrl).toBe(mockFooter.facebookUrl);
      expect(result.instagramUrl).toBe(mockFooter.instagramUrl);
      expect(result.tiktokUrl).toBe(mockFooter.tiktokUrl);
      expect(result.xUrl).toBe(mockFooter.xUrl);
      expect(result.description).toBe(mockFooter.description);

      expect((result as any).id).toBeUndefined();
      expect((result as any).singletonKey).toBeUndefined();
      expect((result as any).createdAt).toBeUndefined();
      expect((result as any).updatedAt).toBeUndefined();
    });

    it('debe lanzar NotFoundException si no existe la fila singleton en consulta pública', async () => {
      (footerRepository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.getFooterPublic()).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('updateFooter y Validación de DTO', () => {
    it('Test 1: PATCH parcial no destructivo - al enviar únicamente { phone: "+503 2222-0000" } se actualiza ese campo y se mantienen intactos los demás', async () => {
      const existingFooter = createMockFooter({
        address: 'Calle Antigua 123',
        email: 'original@enterprise.com',
        facebookUrl: 'https://facebook.com/original',
        instagramUrl: 'https://instagram.com/original',
        tiktokUrl: 'https://tiktok.com/@original',
        xUrl: 'https://x.com/original',
        description: 'Descripción original',
      });
      mockQueryBuilder.getOne.mockResolvedValue(existingFooter);

      const dto: UpdateFooterDto = {
        phone: '+503 2222-0000',
      };

      const result = await service.updateFooter(dto, mockUserContext);

      expect(existingFooter.phone).toBe('+503 2222-0000');
      expect(existingFooter.address).toBe('Calle Antigua 123');
      expect(existingFooter.email).toBe('original@enterprise.com');
      expect(existingFooter.facebookUrl).toBe('https://facebook.com/original');
      expect(existingFooter.instagramUrl).toBe(
        'https://instagram.com/original',
      );
      expect(existingFooter.tiktokUrl).toBe('https://tiktok.com/@original');
      expect(existingFooter.xUrl).toBe('https://x.com/original');
      expect(existingFooter.description).toBe('Descripción original');

      expect(result.phone).toBe('+503 2222-0000');
      expect(result.address).toBe('Calle Antigua 123');
      expect(result.email).toBe('original@enterprise.com');
    });

    it('Test 1.1: PATCH parcial según ejemplo del ERP - actualiza address, phone y description manteniendo los demás campos', async () => {
      const existingFooter = createMockFooter({
        address: 'Colonia Escalón, San Salvador',
        email: 'contacto@tienda.com',
        phone: '+503 0000 0000',
        facebookUrl: 'https://facebook.com/tienda',
        instagramUrl: 'https://instagram.com/tienda',
        tiktokUrl: 'https://tiktok.com/@tienda',
        xUrl: 'https://x.com/tienda',
        description: 'Tu tienda de confianza.',
      });
      mockQueryBuilder.getOne.mockResolvedValue(existingFooter);

      const dto: UpdateFooterDto = {
        address: 'San Salvador, El Salvador',
        phone: '+503 2222 2222',
        description: 'Moda diseñada para acompañarte.',
      };

      const result = await service.updateFooter(dto, mockUserContext);

      expect(result.address).toBe('San Salvador, El Salvador');
      expect(result.phone).toBe('+503 2222 2222');
      expect(result.description).toBe('Moda diseñada para acompañarte.');
      expect(result.email).toBe('contacto@tienda.com');
      expect(result.facebookUrl).toBe('https://facebook.com/tienda');
      expect(result.instagramUrl).toBe('https://instagram.com/tienda');
      expect(result.tiktokUrl).toBe('https://tiktok.com/@tienda');
      expect(result.xUrl).toBe('https://x.com/tienda');
    });

    it('Test 2: Bloqueo pesimista - debe consultar la fila singleton con pessimistic_write (FOR UPDATE) en el QueryRunner', async () => {
      const existingFooter = createMockFooter();
      mockQueryBuilder.getOne.mockResolvedValue(existingFooter);

      const dto: UpdateFooterDto = {
        address: 'Av. Siempre Viva 742',
      };

      await service.updateFooter(dto, mockUserContext);

      expect(dataSource.createQueryRunner).toHaveBeenCalled();
      expect(mockQueryRunner.connect).toHaveBeenCalled();
      expect(mockQueryRunner.startTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.manager.createQueryBuilder).toHaveBeenCalledWith(
        ContentFooterConfig,
        'footer',
      );
      expect(mockQueryBuilder.setLock).toHaveBeenCalledWith(
        'pessimistic_write',
      );
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'footer.singletonKey = :singletonKey',
        { singletonKey: 1 },
      );
      expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });

    it('Test 3: Rechazo de URLs no seguras - debe rechazar redes sociales con protocolo http:// o sin protocolo', async () => {
      const invalidPayload = {
        facebookUrl: 'http://facebook.com/inseguro',
        instagramUrl: 'http://instagram.com/inseguro',
        tiktokUrl: 'tiktok.com/@sinprotocolo',
        xUrl: 'http://x.com/inseguro',
      };

      const dto = plainToInstance(UpdateFooterDto, invalidPayload);
      const errors = await validate(dto);

      expect(errors.length).toBe(4);
      const invalidProperties = errors.map((e) => e.property);
      expect(invalidProperties).toContain('facebookUrl');
      expect(invalidProperties).toContain('instagramUrl');
      expect(invalidProperties).toContain('tiktokUrl');
      expect(invalidProperties).toContain('xUrl');
    });

    it('Test 4: Teléfono string - validar que números con +, espacios, guiones y paréntesis se guarden como string sin conversión numérica', async () => {
      const phoneInput = '+52 (55) 1234-5678';
      const dto = plainToInstance(UpdateFooterDto, { phone: phoneInput });
      const errors = await validate(dto);

      expect(errors).toHaveLength(0);
      expect(dto.phone).toBe(phoneInput);
      expect(typeof dto.phone).toBe('string');

      const existingFooter = createMockFooter();
      mockQueryBuilder.getOne.mockResolvedValue(existingFooter);

      const result = await service.updateFooter(dto, mockUserContext);

      expect(existingFooter.phone).toBe('+52 (55) 1234-5678');
      expect(typeof result.phone).toBe('string');
      expect(result.phone).toBe('+52 (55) 1234-5678');
    });

    it('Test 5: Normalización de cadenas vacías - una cadena vacía enviada se transforma en null', async () => {
      const emptyPayload = {
        address: '',
        email: '   ',
        phone: '',
        description: '   ',
      };

      const dto = plainToInstance(UpdateFooterDto, emptyPayload);
      const errors = await validate(dto);

      expect(errors).toHaveLength(0);
      expect(dto.address).toBeNull();
      expect(dto.email).toBeNull();
      expect(dto.phone).toBeNull();
      expect(dto.description).toBeNull();

      const existingFooter = createMockFooter();
      mockQueryBuilder.getOne.mockResolvedValue(existingFooter);

      const result = await service.updateFooter(dto, mockUserContext);

      expect(existingFooter.address).toBeNull();
      expect(existingFooter.email).toBeNull();
      expect(existingFooter.phone).toBeNull();
      expect(existingFooter.description).toBeNull();
      expect(result.address).toBeNull();
      expect(result.email).toBeNull();
    });

    it('Test 6: Auditoría - confirmar que el servicio de auditoría reciba los valores previos y los nuevos tras la actualización', async () => {
      const existingFooter = createMockFooter({
        address: 'Dirección Antigua',
        email: 'antiguo@enterprise.com',
        phone: '+52 55 1111 2222',
      });
      mockQueryBuilder.getOne.mockResolvedValue(existingFooter);

      const dto: UpdateFooterDto = {
        address: 'Dirección Nueva',
        email: 'nuevo@enterprise.com',
      };

      await service.updateFooter(dto, mockUserContext);

      expect(auditService.log).toHaveBeenCalledTimes(1);
      expect(auditService.log).toHaveBeenCalledWith({
        action: 'UPDATE_FOOTER',
        resource: 'content_footer_config',
        resourceId: existingFooter.id,
        userContext: mockUserContext,
        previousState: {
          address: 'Dirección Antigua',
          email: 'antiguo@enterprise.com',
          phone: '+52 55 1111 2222',
          facebookUrl: 'https://facebook.com/enterprise',
          instagramUrl: 'https://instagram.com/enterprise',
          tiktokUrl: 'https://tiktok.com/@enterprise',
          xUrl: 'https://x.com/enterprise',
          description: 'Líderes en transformación digital y consultoría.',
        },
        newState: {
          address: 'Dirección Nueva',
          email: 'nuevo@enterprise.com',
          phone: '+52 55 1111 2222',
          facebookUrl: 'https://facebook.com/enterprise',
          instagramUrl: 'https://instagram.com/enterprise',
          tiktokUrl: 'https://tiktok.com/@enterprise',
          xUrl: 'https://x.com/enterprise',
          description: 'Líderes en transformación digital y consultoría.',
        },
      });
    });

    it('debe hacer rollback y liberar runner si ocurre un fallo durante la transacción', async () => {
      const existingFooter = createMockFooter();
      mockQueryBuilder.getOne.mockResolvedValue(existingFooter);
      mockQueryRunner.manager.save.mockRejectedValue(
        new Error('Fallo de conexión en DB'),
      );

      const dto: UpdateFooterDto = {
        address: 'Nueva Dirección',
      };

      await expect(service.updateFooter(dto, mockUserContext)).rejects.toThrow(
        'Fallo de conexión en DB',
      );

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('debe lanzar NotFoundException y hacer rollback si la fila singleton no existe durante update', async () => {
      mockQueryBuilder.getOne.mockResolvedValue(null);

      const dto: UpdateFooterDto = {
        address: 'Dirección test',
      };

      await expect(service.updateFooter(dto, mockUserContext)).rejects.toThrow(
        NotFoundException,
      );

      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });
  });
});
