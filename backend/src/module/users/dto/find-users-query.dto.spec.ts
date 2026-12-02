import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { FindUsersQueryDto } from './find-users-query.dto';

describe('FindUsersQueryDto', () => {
  const validationPipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  it('aplica defaults page=1, limit=10 y acepta limit hasta 100', async () => {
    const defaults = (await validationPipe.transform(
      {},
      { type: 'query', metatype: FindUsersQueryDto },
    )) as FindUsersQueryDto;
    expect(defaults.page).toBe(1);
    expect(defaults.limit).toBe(10);

    const maxValid = (await validationPipe.transform(
      {
        page: '2',
        limit: '100',
        search: '  ana_1  ',
        isActive: 'true',
        roleId: 'a2b16384-c113-49cd-b5d6-8c4d5865dec1',
      },
      { type: 'query', metatype: FindUsersQueryDto },
    )) as FindUsersQueryDto;
    expect(maxValid.page).toBe(2);
    expect(maxValid.limit).toBe(100);
    expect(maxValid.search).toBe('ana_1');
    expect(maxValid.isActive).toBe(true);
  });

  it('rechaza limit > 100, page < 1, roleId no UUIDv4 y isActive inválido', async () => {
    for (const invalidQuery of [
      { limit: '101' },
      { limit: '0' },
      { page: '0' },
      { roleId: 'not-a-uuid' },
      { isActive: 'maybe' },
    ]) {
      await expect(
        validationPipe.transform(invalidQuery, {
          type: 'query',
          metatype: FindUsersQueryDto,
        }),
      ).rejects.toThrow(BadRequestException);
    }
  });
});
