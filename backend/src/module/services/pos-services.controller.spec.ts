import { Test, TestingModule } from '@nestjs/testing';
import { PosServicesController } from './pos-services.controller';
import { PosServicesService } from './services.service';
import { GetPosServicesQueryDto } from './dto/get-pos-services-query.dto';
import { CreatePosServiceDto } from './dto/create-pos-service.dto';
import { PosServiceResponseDto } from './dto/pos-service-response.dto';
import { ServiceStatus } from './enums/service-status.enum';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { UsersService } from '../users/users.service';

describe('PosServicesController', () => {
  let controller: PosServicesController;
  let service: PosServicesService;

  const mockServiceResponse: PosServiceResponseDto = {
    id: 'serv-uuid-1',
    name: 'Mantenimiento Impresora Térmica',
    description: 'Limpieza de cabezal',
    status: ServiceStatus.ACTIVE,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPaginatedResponse = {
    data: [mockServiceResponse],
    meta: {
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  };

  const mockPosServicesService = {
    findAll: jest.fn().mockResolvedValue(mockPaginatedResponse),
    create: jest.fn().mockResolvedValue(mockServiceResponse),
  };

  const mockUsersService = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PosServicesController],
      providers: [
        {
          provide: PosServicesService,
          useValue: mockPosServicesService,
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

    controller = module.get<PosServicesController>(PosServicesController);
    service = module.get<PosServicesService>(PosServicesService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('GET /api/v1/pos/services', () => {
    it('debe retornar catálogo de servicios activos paginado para autocompletado en POS', async () => {
      const queryDto: GetPosServicesQueryDto = { page: 1, limit: 20 };
      const result = await controller.findAll(queryDto);

      expect(result).toEqual(mockPaginatedResponse);
      expect(service.findAll).toHaveBeenCalledWith(queryDto);
    });
  });

  describe('POST /api/v1/pos/services', () => {
    it('debe crear un nuevo servicio reutilizable en el catálogo', async () => {
      const createDto: CreatePosServiceDto = {
        name: 'Mantenimiento Impresora Térmica',
        description: 'Limpieza de cabezal',
      };

      const result = await controller.create(createDto);

      expect(result).toEqual({ data: mockServiceResponse });
      expect(service.create).toHaveBeenCalledWith(createDto);
    });
  });
});
