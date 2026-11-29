import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';
import { User } from '../../users/entities/user.entity';
import { AuthorizationService } from '../services/authorization.service';

describe('JwtStrategy (BE-EQP02-06)', () => {
  let strategy: JwtStrategy;
  let mockUserRepository: any;
  let authorizationService: AuthorizationService;

  beforeEach(async () => {
    mockUserRepository = {
      findOne: jest.fn(),
    };

    authorizationService = new AuthorizationService();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockReturnValue('test-secret-key'),
          },
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        {
          provide: AuthorizationService,
          useValue: authorizationService,
        },
      ],
    }).compile();

    strategy = module.get<JwtStrategy>(JwtStrategy);
  });

  it('valida exitosamente, propaga mustChangePassword y username, y resuelve permisos desde roles persistidos', async () => {
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-uuid-1',
      username: 'user.erp',
      email: 'user@example.com',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      mustChangePassword: true,
      tokenVersion: 2,
      deletedAt: null,
      roles: [{ name: 'EMPLEADO' }],
      modulePermissions: [{ moduleCode: 'dashboard' }],
    });

    const payload = {
      sub: 'user-uuid-1',
      email: 'user@example.com',
      tokenVersion: 2,
    };

    const result = await strategy.validate(payload);
    expect(result.id).toBe('user-uuid-1');
    expect(result.username).toBe('user.erp');
    expect(result.mustChangePassword).toBe(true);
    expect(result.roles).toEqual(['EMPLEADO']);
    expect(result.modulePermissions).toEqual(['dashboard']);
    expect(result.permissions).toContain('dashboard:read');
    expect(result.permissions).not.toContain('pos:read');
    expect(result.isPrivileged).toBe(false);
  });

  it('evita suplantacion ignorando claims manipulados en payload (rol ADMIN pero BD EMPLEADO)', async () => {
    // Validacion de roles contra BD
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-uuid-2',
      email: 'emp@example.com',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      tokenVersion: 1,
      deletedAt: null,
      roles: [{ name: 'EMPLEADO' }],
      modulePermissions: [],
    });

    const manipulatedPayload = {
      sub: 'user-uuid-2',
      email: 'emp@example.com',
      rol: 'ADMIN',
      role: 'ADMIN',
      tokenVersion: 1,
    };

    const result = await strategy.validate(manipulatedPayload);
    expect(result.roles).toEqual(['EMPLEADO']);
    expect(result.isPrivileged).toBe(false);
    expect(result.permissions).toEqual([]);
  });

  it('lanza 401 si el usuario no existe en la base de datos', async () => {
    mockUserRepository.findOne.mockResolvedValue(null);
    await expect(
      strategy.validate({ sub: 'missing-uuid', tokenVersion: 1 }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('lanza 401 si el usuario tiene baja logica (deletedAt)', async () => {
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-deleted',
      isActive: true,
      deletedAt: new Date(),
    });
    await expect(
      strategy.validate({ sub: 'user-deleted', tokenVersion: 1 }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('lanza 401 si la cuenta esta inactiva', async () => {
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-inactive',
      isActive: false,
      deletedAt: null,
    });
    await expect(
      strategy.validate({ sub: 'user-inactive', tokenVersion: 1 }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('lanza 401 si la cuenta esta bloqueada', async () => {
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-blocked',
      isActive: true,
      isBlocked: true,
      lockedUntil: null,
      deletedAt: null,
    });
    await expect(
      strategy.validate({ sub: 'user-blocked', tokenVersion: 1 }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('lanza 401 si tokenVersion del JWT no coincide con el tokenVersion de BD', async () => {
    // Validacion de tokenVersion contra BD
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-uuid',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      deletedAt: null,
      tokenVersion: 5,
    });
    await expect(
      strategy.validate({ sub: 'user-uuid', tokenVersion: 4 }),
    ).rejects.toThrow(UnauthorizedException);
  });
});
