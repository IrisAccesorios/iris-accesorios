import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Observable } from 'rxjs';
import { assertPasswordChangeNotPending } from '../../module/auth/guards/must-change-password.guard';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  canActivate(
    context: ExecutionContext,
  ): boolean | Promise<boolean> | Observable<boolean> {
    return super.canActivate(context);
  }

  handleRequest<TUser = any>(
    err: any,
    user: any,
    _info: any,
    context?: ExecutionContext,
  ): TUser {
    if (err || !user) {
      throw err instanceof UnauthorizedException
        ? err
        : new UnauthorizedException(
            'Token de acceso inválido, expirado o no proporcionado',
          );
    }
    if (context) {
      assertPasswordChangeNotPending(context, user);
    }
    return user as TUser;
  }
}
