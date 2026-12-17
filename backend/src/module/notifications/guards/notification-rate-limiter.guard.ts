import {
  CanActivate,
  ExecutionContext,
  Injectable,
  HttpException,
  HttpStatus,
} from '@nestjs/common';

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

@Injectable()
export class NotificationRateLimiterGuard implements CanActivate {
  private readonly hits = new Map<string, RateLimitRecord>();
  private readonly windowMs = 60 * 1000; // 1 minuto
  private readonly maxHits = 60; // Máximo 60 peticiones por minuto

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const identifier =
      request.user?.id ||
      request.headers['x-forwarded-for'] ||
      request.ip ||
      'global';
    const key = `${request.method}:${request.path}:${identifier}`;

    const now = Date.now();
    const record = this.hits.get(key);

    if (!record || now > record.resetTime) {
      this.hits.set(key, { count: 1, resetTime: now + this.windowMs });
      return true;
    }

    if (record.count >= this.maxHits) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message:
            'Demasiadas solicitudes al servicio de notificaciones. Por favor espere.',
          error: 'Too Many Requests',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    record.count += 1;
    return true;
  }
}
