import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { RefreshTokenService } from './refresh-token.service';
import { RefreshToken } from '../../users/entities/refresh-token.entity';

describe('RefreshTokenService', () => {
  let service: RefreshTokenService;
  let mockRepo: { update: jest.Mock };

  beforeEach(async () => {
    mockRepo = {
      update: jest.fn().mockResolvedValue({ affected: 2 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RefreshTokenService,
        {
          provide: getRepositoryToken(RefreshToken),
          useValue: mockRepo,
        },
      ],
    }).compile();

    service = module.get<RefreshTokenService>(RefreshTokenService);
  });

  it('revokeAllUserTokens ejecuta update persistente (revoked = true) usando el repositorio por defecto', async () => {
    await service.revokeAllUserTokens('user-uuid-1');

    expect(mockRepo.update).toHaveBeenCalledWith(
      { userId: 'user-uuid-1', revoked: false },
      { revoked: true },
    );
  });

  it('revokeAllUserTokens soporta EntityManager transaccional para revocar dentro de la misma transacción', async () => {
    const txRepo = {
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const mockManager = {
      getRepository: jest.fn().mockReturnValue(txRepo),
    } as unknown as EntityManager;

    await service.revokeAllUserTokens('user-uuid-2', mockManager);

    expect(mockManager.getRepository).toHaveBeenCalledWith(RefreshToken);
    expect(txRepo.update).toHaveBeenCalledWith(
      { userId: 'user-uuid-2', revoked: false },
      { revoked: true },
    );
    expect(mockRepo.update).not.toHaveBeenCalled();
  });
});
