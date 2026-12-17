import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConflictException } from '@nestjs/common';
import { PosServicesService } from './services.service';
import { PosService } from './entities/pos-service.entity';
import { ServiceStatus } from './enums/service-status.enum';
import { CreatePosServiceDto } from './dto/create-pos-service.dto';

describe('PosServicesService', () => {
  let service: PosServicesService;
  let repository: Repository<PosService>;

  const mockQueryBuilder = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn(),
    getOne: jest.fn(),
  };

  const mockRepository = {
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    create: jest.fn(),
    save: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PosServicesService,
        {
          provide: getRepositoryToken(PosService),
          useValue: mockRepository,
        },
      ],
    }).compile();

    service = module.get<PosServicesService>(PosServicesService);
    repository = module.get<Repository<PosService>>(
      getRepositoryToken(PosService),
    );
    jest.clearAllMocks();
    mockRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);
  });

  describe('findAll', () => {
    it('debe listar solo servicios activos no eliminados por defecto', async () => {
      const mockService: Partial<PosService> = {
        id: 'serv-uuid-1',
        name: 'Instalación POS',
        status: ServiceStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockQueryBuilder.getManyAndCount.mockResolvedValue([[mockService], 1]);

      const result = await service.findAll({});

      expect(result.data).toHaveLength(1);
      expect(result.data[0].name).toBe('Instalación POS');
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        's.status = :status',
        {
          status: ServiceStatus.ACTIVE,
        },
      );
    });

    it('debe filtrar por término de búsqueda y estado', async () => {
      mockQueryBuilder.getManyAndCount.mockResolvedValue([[], 0]);

      await service.findAll({
        search: 'Instalación',
        status: ServiceStatus.INACTIVE,
      });

      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        's.status = :status',
        {
          status: ServiceStatus.INACTIVE,
        },
      );
      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith('s.name', 'ASC');
    });
  });

  describe('create', () => {
    it('debe registrar exitosamente un nuevo servicio en el catálogo', async () => {
      mockQueryBuilder.getOne.mockResolvedValue(null);
      const createDto: CreatePosServiceDto = {
        name: 'Soporte Técnico POS',
        description: 'Asistencia 24/7',
      };

      const mockSavedService: Partial<PosService> = {
        id: 'serv-uuid-2',
        ...createDto,
        status: ServiceStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockRepository.create.mockReturnValue(mockSavedService);
      mockRepository.save.mockResolvedValue(mockSavedService);

      const result = await service.create(createDto);

      expect(result.id).toBe('serv-uuid-2');
      expect(result.name).toBe('Soporte Técnico POS');
      expect(mockRepository.save).toHaveBeenCalled();
    });

    it('debe lanzar ConflictException (409) al intentar registrar un servicio con nombre duplicado', async () => {
      const mockExistingService: Partial<PosService> = {
        id: 'serv-uuid-existing',
        name: 'Soporte Técnico POS',
      };
      mockQueryBuilder.getOne.mockResolvedValue(mockExistingService);

      const createDto: CreatePosServiceDto = {
        name: 'Soporte Técnico POS',
      };

      await expect(service.create(createDto)).rejects.toThrow(
        ConflictException,
      );
    });
  });
});
