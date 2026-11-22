import { Test, TestingModule } from '@nestjs/testing';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

describe('UsersController', () => {
  let controller: UsersController;
  let service: any;

  beforeEach(async () => {
    service = {
      create: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      assignRoles: jest.fn(),
      replaceModulePermissions: jest.fn(),
      resendInvitation: jest.fn(),
      unlockAndResetPassword: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  describe('POST /users (create)', () => {
    const mockCreateDto: CreateUserDto = {
      firstName: 'Ana',
      lastName: 'Gutiérrez',
      email: 'ana.gutierrez@empresa.com',
      roleIds: ['a2b16384-c113-49cd-b5d6-8c4d5865dec1'],
      modulePermissions: ['dashboard', 'orders'],
    };

    const mockSavedUser = {
      id: 'user-uuid-1',
      firstName: 'Ana',
      lastName: 'Gutiérrez',
      email: 'ana.gutierrez@empresa.com',
      phone: null,
      isActive: true,
      isBlocked: false,
      mustChangePassword: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: new Date('2026-08-26T12:00:00.000Z'),
      updatedAt: new Date('2026-08-26T12:00:00.000Z'),
      roles: [{ id: 'role-1', name: 'EMPLEADO', description: 'Empleado ERP' }],
      modulePermissions: ['dashboard', 'orders'],
    };

    it('debe crear un usuario exitosamente y retornar UserResponseDto sin exponer contraseñas', async () => {
      service.create.mockResolvedValue({
        user: mockSavedUser,
        invitationSent: true,
      });

      const mockReq = {
        user: { id: 'admin-id', roles: ['ADMIN'] },
      };

      const result = await controller.create(mockReq, mockCreateDto);

      expect(service.create).toHaveBeenCalledWith(mockCreateDto, mockReq.user);
      expect(result.status).toBe('success');
      expect(result.invitationSent).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.data.id).toBe('user-uuid-1');
      expect(result.data.email).toBe('ana.gutierrez@empresa.com');
      expect(result.data.mustChangePassword).toBe(true);

      // Verificación estricta de no exposición de secretos
      expect((result.data as any).passwordHash).toBeUndefined();
      expect((result.data as any).password).toBeUndefined();
      expect((result.data as any).temporaryPassword).toBeUndefined();
      expect((result as any).temporaryPassword).toBeUndefined();
    });

    it('debe propagar ConflictException si el correo ya existe', async () => {
      service.create.mockRejectedValue(new ConflictException('El correo electrónico ya está registrado'));

      const mockReq = { user: { id: 'admin-id', roles: ['ADMIN'] } };

      await expect(controller.create(mockReq, mockCreateDto)).rejects.toThrow(ConflictException);
    });

    it('debe propagar ForbiddenException si el actor no tiene privilegios para asignar roles administrativos', async () => {
      service.create.mockRejectedValue(new ForbiddenException('Operación denegada'));

      const mockReq = { user: { id: 'ordinary-id', roles: ['EMPLEADO'] } };

      await expect(controller.create(mockReq, mockCreateDto)).rejects.toThrow(ForbiddenException);
    });

    it('debe propagar NotFoundException si los roles especificados no existen', async () => {
      service.create.mockRejectedValue(new NotFoundException('Uno o más roles especificados no fueron encontrados'));

      const mockReq = { user: { id: 'admin-id', roles: ['ADMIN'] } };

      await expect(controller.create(mockReq, mockCreateDto)).rejects.toThrow(NotFoundException);
    });

    it('debe propagar el error si MailService falla al enviar el correo de credenciales', async () => {
      service.create.mockRejectedValue(new Error('MAIL_DISPATCH_FAILED'));

      const mockReq = { user: { id: 'admin-id', roles: ['ADMIN'] } };

      await expect(controller.create(mockReq, mockCreateDto)).rejects.toThrow('MAIL_DISPATCH_FAILED');
    });
  });
});
