import { Injectable, UnauthorizedException, Optional } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { AuthorizationService } from '../services/authorization.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly fallbackAuthService = new AuthorizationService();

  constructor(
    configService: ConfigService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @Optional()
    private readonly authorizationService?: AuthorizationService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET')!,
    });
  }

  async validate(payload: any) {
    // Consulta optimizada en un solo roundtrip sin problemas N+1
    const user = await this.userRepository.findOne({
      where: { id: payload.sub },
      relations: ['roles', 'modulePermissions'],
      withDeleted: true,
    });

    if (!user || user.deletedAt) {
      throw new UnauthorizedException(
        'Acceso no autorizado. Usuario no encontrado o inactivo.',
      );
    }

    if (!user.isActive) {
      throw new UnauthorizedException(
        'Acceso no autorizado. La cuenta se encuentra inactiva.',
      );
    }

    if (
      user.isBlocked ||
      (user.lockedUntil && new Date() < new Date(user.lockedUntil))
    ) {
      throw new UnauthorizedException(
        'Acceso no autorizado. La cuenta se encuentra bloqueada.',
      );
    }

    // Validacion estricta de sesion activa (tokenVersion contra BD)
    if (user.tokenVersion !== payload.tokenVersion) {
      throw new UnauthorizedException(
        'Acceso no autorizado. La sesión ha sido invalidada.',
      );
    }

    // Roles persistidos en BD para evitar suplantacion desde claims manipulados de JWT
    const roles = (user.roles || [])
      .map((r) => (typeof r === 'string' ? r : r.name || ''))
      .filter(Boolean);
    const moduleCodes = (user.modulePermissions || []).map(
      (mp) => mp.moduleCode,
    );

    const authService = this.authorizationService || this.fallbackAuthService;
    const permissions = Array.from(
      authService.resolvePermissions(
        roles,
        moduleCodes,
        user.id,
        user.tokenVersion,
      ),
    );

    return {
      userId: user.id,
      id: user.id,
      username: user.username,
      email: user.email,
      roles,
      rol: roles[0] || '',
      modulePermissions: moduleCodes,
      permissions,
      tokenVersion: user.tokenVersion,
      mustChangePassword: Boolean(user.mustChangePassword),
      isPrivileged: roles.includes('ADMIN') || roles.includes('SUPERADMIN'),
      ...(payload.branchId !== undefined ? { branchId: payload.branchId } : {}),
      ...(payload.assignedBranchId !== undefined
        ? { assignedBranchId: payload.assignedBranchId }
        : {}),
      ...(payload.branchIds !== undefined
        ? { branchIds: payload.branchIds }
        : {}),
    };
  }
}
