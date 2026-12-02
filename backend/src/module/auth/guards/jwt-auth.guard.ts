import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { assertPasswordChangeNotPending } from './must-change-password.guard';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser = any>(
    err: any,
    user: any,
    _info: any,
    context?: ExecutionContext,
  ): TUser {
    if (err || !user) {
      throw (
        err ||
        new UnauthorizedException({
          statusCode: 401,
          message: 'Acceso no autorizado. Token inválido o inexistente.',
          error: 'Unauthorized',
        })
      );
    }
    if (context) {
      assertPasswordChangeNotPending(context, user);
    }
    return user as TUser;
  }
}
