import { PasswordResetLimiterService } from './password-reset-limiter.service';
import { PasswordResetCryptoService } from './password-reset-crypto.service';
import { ConfigService } from '@nestjs/config';

describe('PostgreSQL shared rate limiting / BE-AUTH/MAIL 17', () => {
  const rows = new Map<string, number>();
  const fakeDb: any = {
    transaction: async (fn: (manager: any) => Promise<any>) =>
      fn({
        query: async (_sql: string, params: any[]) => {
          const id = `${params[0]}:${params[1]}:${params[2]}`;
          const hits = (rows.get(id) || 0) + 1;
          rows.set(id, hits);
          return [{ hits }];
        },
      }),
  };
  const crypto = new PasswordResetCryptoService({
    get: () => 'a'.repeat(64),
  } as unknown as ConfigService);
  beforeEach(() => rows.clear());

  it('enforces identity limits across limiter instances (4 forgot requests per window)', async () => {
    const one = new PasswordResetLimiterService(fakeDb, crypto);
    const two = new PasswordResetLimiterService(fakeDb, crypto);
    for (let i = 0; i < 2; i++)
      await one.check('forgot', '203.0.113.1', 'test@example.org');
    for (let i = 0; i < 2; i++)
      await two.check('forgot', '203.0.113.1', 'test@example.org');
    await expect(
      two.check('forgot', '203.0.113.1', 'test@example.org'),
    ).rejects.toMatchObject({ status: 429 });
  });

  it('uses pseudonymous HMAC keys, never raw email / IP in stored scope key', async () => {
    const one = new PasswordResetLimiterService(fakeDb, crypto);
    await one.check('verify', '198.51.100.10', 'buyer@example.org');
    for (const key of rows.keys()) {
      expect(key).not.toContain('buyer@example.org');
      expect(key).not.toContain('198.51.100.10');
    }
  });
});
