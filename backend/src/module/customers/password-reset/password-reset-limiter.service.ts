import { HttpException, Injectable, HttpStatus } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PasswordResetCryptoService } from './password-reset-crypto.service';

@Injectable()
export class PasswordResetLimiterService {
  constructor(
    private readonly db: DataSource,
    private readonly crypto: PasswordResetCryptoService,
  ) {}
  /** Shared PostgreSQL fixed-window counters; safe across separate backend instances. */
  async check(
    endpoint: 'forgot' | 'verify' | 'reset',
    ip: string,
    identity?: string,
  ): Promise<void> {
    const budgets: Record<
      string,
      { ip: number; identity: number; window: number }
    > = {
      forgot: { ip: 12, identity: 4, window: 600 },
      verify: { ip: 40, identity: 20, window: 600 },
      reset: { ip: 25, identity: 0, window: 600 },
    };
    const budget = budgets[endpoint];
    const now = Math.floor(Date.now() / 1000);
    const bucket = Math.floor(now / budget.window);
    const keys = [{ type: 'ip', value: ip || 'unknown', max: budget.ip }];
    if (identity && budget.identity)
      keys.push({ type: 'identity', value: identity, max: budget.identity });
    const results = await this.db.transaction(async (manager) => {
      const rows: number[] = [];
      for (const key of keys) {
        const digest = this.crypto.opaqueKey(
          `rate:${endpoint}:${key.type}`,
          key.value,
        );
        const result: Array<{ hits: number }> = await manager.query(
          `
          INSERT INTO customer_password_reset_rate_limits (scope_key, endpoint, bucket, hits, expires_at)
          VALUES ($1, $2, $3, 1, to_timestamp($4))
          ON CONFLICT (scope_key, endpoint, bucket)
          DO UPDATE SET hits = customer_password_reset_rate_limits.hits + 1
          RETURNING hits`,
          [digest, endpoint, bucket, (bucket + 1) * budget.window],
        );
        rows.push(Number(result[0].hits));
      }
      return rows;
    });
    if (results.some((value, i) => value > keys[i].max)) {
      const retryAfter = (bucket + 1) * budget.window - now;
      throw new HttpException(
        {
          code: 'RESET_RATE_LIMITED',
          message: 'Demasiadas solicitudes, inténtalo más tarde',
        },
        HttpStatus.TOO_MANY_REQUESTS,
        { cause: { retryAfter } },
      );
    }
  }
}
