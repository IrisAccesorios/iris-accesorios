import {
  Injectable,
  UnauthorizedException,
  ExecutionContext,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class OrderStatusAuthGuard extends AuthGuard(['jwt', 'customer-jwt']) {
  handleRequest(err: any, user: any, info: any) {
    if (err || !user) {
      const isExpired =
        info?.name === 'TokenExpiredError' ||
        (typeof info?.message === 'string' &&
          info.message.toLowerCase().includes('expired'));

      throw (
        err ||
        new UnauthorizedException({
          statusCode: 401,
          code: isExpired ? 'TOKEN_EXPIRED' : 'UNAUTHORIZED',
          message: isExpired
            ? 'El token de autenticación ha expirado'
            : 'Acceso no autorizado. Token inválido o inexistente.',
          error: 'Unauthorized',
        })
      );
    }
    return user;
  }
}
