import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  UnprocessableEntityException,
  HttpException,
  HttpStatus,
  Logger,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';
import { User } from '../../users/entities/user.entity';
import { RefreshToken } from '../../users/entities/refresh-token.entity';
import { PasswordResetToken } from '../../users/entities/password-reset-token.entity';
import { PASSWORD_COMPLEXITY_REGEX } from '../dto/change-password.dto';
import { Cart } from '../../cart/entities/cart.entity';
import { HashService } from './hash.service';
import { RefreshTokenService } from './refresh-token.service';
import { RegisterDto } from '../dto/register.dto';
import { MailService } from '../../mail/services/mail.service';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private forgotPasswordRateLimitMap = new Map<
    string,
    { count: number; resetAt: number }
  >();

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Cart)
    private readonly cartRepository: Repository<Cart>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    @InjectRepository(PasswordResetToken)
    private readonly passwordResetTokenRepository: Repository<PasswordResetToken>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly hashService: HashService,
    @Optional()
    private readonly mailService?: MailService,
    @Optional()
    private readonly dataSource?: DataSource,
    @Optional()
    private readonly refreshTokenService?: RefreshTokenService,
  ) {}

  /**
   * Registro de un nuevo usuario en la plataforma:
   * 1. Verifica si el email ya se encuentra registrado (HTTP 409 Conflict).
   * 2. Hashea la contraseña del usuario.
   * 3. Crea el registro en BD de User y le asigna automáticamente un Cart.
   * 4. Retorna la entidad del usuario recién creado omitiendo la contraseña.
   */
  async register(
    registerDto: RegisterDto,
  ): Promise<Omit<User, 'passwordHash'>> {
    const existingUser = await this.userRepository.findOneBy({
      email: registerDto.email,
    });

    if (existingUser) {
      throw new ConflictException('El correo electrónico ya está registrado');
    }

    const hashedPassword = await this.hashService.hashPassword(
      registerDto.password,
    );

    const [firstName, ...lastNameParts] = registerDto.nombre.split(' ');
    const lastName = lastNameParts.join(' ') || '';

    const newUser = this.userRepository.create({
      firstName,
      lastName,
      email: registerDto.email,
      passwordHash: hashedPassword,
    });

    const savedUser = await this.userRepository.save(newUser);

    const newCart = this.cartRepository.create({ customerId: savedUser.id });
    await this.cartRepository.save(newCart);

    const { passwordHash: _, ...result } = savedUser;
    return result;
  }

  /**
   * Genera el SHA-256 hash de un token para almacenamiento seguro en BD.
   */
  public hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private loginRateLimitMap = new Map<
    string,
    { count: number; resetAt: number }
  >();

  checkLoginRateLimit(
    identifier: string,
    maxRequests = 10,
    windowMs = 5 * 60 * 1000,
  ): void {
    const now = Date.now();

    if (this.loginRateLimitMap.size > 1000) {
      for (const [key, val] of this.loginRateLimitMap.entries()) {
        if (now > val.resetAt) {
          this.loginRateLimitMap.delete(key);
        }
      }
    }

    const record = this.loginRateLimitMap.get(identifier);
    if (!record || now > record.resetAt) {
      this.loginRateLimitMap.set(identifier, {
        count: 1,
        resetAt: now + windowMs,
      });
      return;
    }

    if (record.count >= maxRequests) {
      this.logger.warn(
        `[SECURITY AUDIT] Rate limit excedido para login. identifier: ${identifier}, timestamp: ${new Date().toISOString()}`,
      );
      throw new HttpException(
        'Demasiados intentos de inicio de sesión. Por favor intente más tarde.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    record.count += 1;
  }

  isPrivilegedUser(user: User): boolean {
    if (!user) return false;
    const roles = user.roles;
    if (roles && Array.isArray(roles) && roles.length > 0) {
      return roles.some((r: any) => {
        const name = typeof r === 'string' ? r : r?.name;
        const upper = (name || '').trim().toUpperCase();
        return upper === 'ADMIN' || upper === 'SUPERADMIN';
      });
    }
    return false;
  }

  checkAccountStatus(user: User): void {
    if (
      user.isBlocked ||
      (user.lockedUntil !== null &&
        user.lockedUntil !== undefined &&
        new Date() < user.lockedUntil)
    ) {
      throw new HttpException(
        'La cuenta se encuentra bloqueada por múltiples intentos fallidos',
        HttpStatus.LOCKED,
      );
    }
    if (!user.isActive) {
      throw new UnauthorizedException('La cuenta se encuentra inactiva');
    }
  }

  checkLockout(user: User): void {
    this.checkAccountStatus(user);
  }

  async handleFailedLogin(
    user: User,
    context?: { ip?: string; userAgent?: string; correlationId?: string },
  ): Promise<void> {
    let isPrivileged = this.isPrivilegedUser(user);

    if (!isPrivileged && user.id && (!user.roles || user.roles.length === 0)) {
      const dbUser = await this.userRepository.findOne({
        where: { id: user.id },
        relations: ['roles'],
      });
      if (dbUser?.roles) {
        user.roles = dbUser.roles;
        isPrivileged = this.isPrivilegedUser(user);
      }
    }

    const processIncrement = async (
      targetUser: User,
      saveFn: (u: User) => Promise<User>,
    ) => {
      const attempts = (targetUser.failedLoginAttempts || 0) + 1;
      targetUser.failedLoginAttempts = attempts;

      this.logger.warn(
        JSON.stringify({
          event: 'FAILED_LOGIN_ATTEMPT',
          userId: targetUser.id,
          email: targetUser.email,
          failedAttempts: attempts,
          isPrivileged,
          isBlocked: !isPrivileged && attempts >= 3,
          timestamp: new Date().toISOString(),
          ip: context?.ip || 'UNKNOWN',
          userAgent: context?.userAgent || 'UNKNOWN',
          correlationId: context?.correlationId || 'NONE',
          reason: 'INVALID_CREDENTIALS',
        }),
      );

      // Exención de bloqueo automático por umbral para ADMIN y SUPERADMIN
      if (isPrivileged) {
        await saveFn(targetUser);
        return;
      }

      // Bloqueo persistente al 3er intento fallido para cuentas ordinarias
      if (attempts >= 3) {
        targetUser.lockedUntil = new Date();
        targetUser.isBlocked = true;
        await saveFn(targetUser);
        throw new HttpException(
          'La cuenta se encuentra bloqueada por múltiples intentos fallidos',
          HttpStatus.LOCKED,
        );
      }

      await saveFn(targetUser);
    };

    if (this.dataSource && typeof this.dataSource.transaction === 'function' && user.id) {
      try {
        await this.dataSource.transaction(async (em) => {
          const locked = await em.findOne(User, {
            where: { id: user.id },
            relations: ['roles'],
            lock: { mode: 'pessimistic_write' },
          });
          const current = locked || user;
          await processIncrement(current, async (u) => {
            const saved = await em.save(User, u);
            user.failedLoginAttempts = saved.failedLoginAttempts;
            user.isBlocked = saved.isBlocked;
            user.lockedUntil = saved.lockedUntil;
            return saved;
          });
        });
        return;
      } catch (error) {
        if (error instanceof HttpException) {
          throw error;
        }
      }
    }

    await processIncrement(user, async (u) => {
      return await this.userRepository.save(u);
    });
  }

  async handleSuccessfulLogin(user: User): Promise<void> {
    if (
      user.failedLoginAttempts > 0 ||
      user.lockedUntil !== null
    ) {
      user.failedLoginAttempts = 0;
      user.lockedUntil = null;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await this.userRepository.save(user);
    }
  }

  async resolveUserBranchScope(user: User | any): Promise<{
    isPrivileged: boolean;
    branchId: string | null;
    assignedBranchId: string | null;
    branchIds: string[];
    branch: { id: string; code?: string | null; name?: string | null } | null;
  }> {
    const isPrivileged = this.isPrivilegedUser(user);
    if (isPrivileged) {
      return {
        isPrivileged: true,
        branchId: null,
        assignedBranchId: null,
        branchIds: [],
        branch: null,
      };
    }

    const explicitIds: string[] = [];
    if (user?.branchId) explicitIds.push(String(user.branchId));
    if (user?.assignedBranchId) explicitIds.push(String(user.assignedBranchId));
    if (user?.branch_id) explicitIds.push(String(user.branch_id));
    if (user?.branch?.id) explicitIds.push(String(user.branch.id));
    if (Array.isArray(user?.branchIds)) {
      for (const id of user.branchIds) {
        if (id) explicitIds.push(String(id));
      }
    }
    if (Array.isArray(user?.branches)) {
      for (const b of user.branches) {
        if (b?.id) explicitIds.push(String(b.id));
      }
    }

    let branchIds = Array.from(new Set(explicitIds.filter(Boolean)));
    let branch: { id: string; code?: string | null; name?: string | null } | null =
      user?.branch?.id
        ? {
            id: String(user.branch.id),
            code: user.branch.code ?? null,
            name: user.branch.name ?? null,
          }
        : null;

    const roles = Array.isArray(user?.roles)
      ? user.roles
          .map((r: any) =>
            (typeof r === 'string' ? r : r?.name || '').trim().toUpperCase(),
          )
          .filter(Boolean)
      : [];
    const hasInternalNonAdminRole = roles.some(
      (r: string) => r !== 'CLIENTE' && r !== 'CUSTOMER',
    );

    if (
      branchIds.length === 0 &&
      hasInternalNonAdminRole &&
      this.dataSource &&
      typeof this.dataSource.query === 'function'
    ) {
      try {
        const rows = await this.dataSource.query(
          `SELECT id, code, name FROM branches WHERE is_active = true AND deleted_at IS NULL ORDER BY created_at ASC`,
        );
        if (Array.isArray(rows) && rows.length > 0) {
          branchIds = rows.map((r: any) => String(r.id)).filter(Boolean);
          branch = {
            id: String(rows[0].id),
            code: rows[0].code ?? null,
            name: rows[0].name ?? null,
          };
        }
      } catch {
        // Fallback silencioso si la tabla branches no está disponible en un contexto aislado
      }
    }

    const branchId = branchIds[0] ?? null;
    if (!branch && branchId) {
      branch = { id: branchId };
    }

    return {
      isPrivileged: false,
      branchId,
      assignedBranchId: branchId,
      branchIds,
      branch,
    };
  }

  buildAuthUserResponse(
    user: User | any,
    branchScope?: {
      isPrivileged: boolean;
      branchId: string | null;
      assignedBranchId: string | null;
      branchIds: string[];
      branch: { id: string; code?: string | null; name?: string | null } | null;
    },
  ) {
    const rol =
      user.roles && user.roles.length > 0
        ? typeof user.roles[0] === 'string'
          ? user.roles[0]
          : user.roles[0].name
        : user.rol || 'cliente';
    const nombre =
      `${user.firstName || ''} ${user.lastName || ''}`.trim() ||
      user.nombre ||
      user.email;

    const baseUser: any = {
      id: user.id,
      username: user.username,
      nombre,
      email: user.email,
      rol,
      mustChangePassword: user.mustChangePassword,
    };

    if (branchScope && !branchScope.isPrivileged) {
      baseUser.branchId = branchScope.branchId;
      baseUser.assignedBranchId = branchScope.assignedBranchId;
      baseUser.branchIds = branchScope.branchIds;
      baseUser.branch = branchScope.branch;
    }

    return baseUser;
  }

  /**
   * Emite un Access Token (JWT) con vigencia de 15 minutos.
   */
  async issueAccessToken(
    user: User,
    resolvedScope?: Awaited<ReturnType<AuthService['resolveUserBranchScope']>>,
  ): Promise<string> {
    this.checkAccountStatus(user);

    const rol =
      user.roles && user.roles.length > 0 ? user.roles[0].name : 'cliente';

    const branchScope =
      resolvedScope ?? (await this.resolveUserBranchScope(user));

    const payload: Record<string, any> = {
      sub: user.id,
      email: user.email,
      rol,
      tokenVersion: user.tokenVersion,
    };

    if (!branchScope.isPrivileged) {
      if (branchScope.branchId) {
        payload.branchId = branchScope.branchId;
        payload.assignedBranchId = branchScope.assignedBranchId;
      }
      if (branchScope.branchIds.length > 0) {
        payload.branchIds = branchScope.branchIds;
      }
    }

    const secret =
      this.configService.get<string>('JWT_SECRET') || 'default_secret';
    const expiresIn = this.configService.get<string>('JWT_EXPIRES_IN', '15m');

    return this.jwtService.signAsync(payload, {
      secret,
      expiresIn: expiresIn as any,
    });
  }

  /**
   * Emite un Refresh Token (JWT) con vigencia de 7 días, calcula su hash SHA-256 y lo guarda en BD.
   */
  async issueRefreshToken(
    userId: string,
    manager?: EntityManager,
  ): Promise<string> {
    const refreshSecret =
      this.configService.get<string>('JWT_REFRESH_SECRET') ||
      this.configService.get<string>('JWT_SECRET') ||
      'default_secret';
    const refreshExpiresIn = this.configService.get<string>(
      'JWT_REFRESH_EXPIRES_IN',
      '7d',
    );

    const rawRefreshToken = await this.jwtService.signAsync(
      { sub: userId, type: 'refresh', jti: crypto.randomUUID() },
      { secret: refreshSecret, expiresIn: refreshExpiresIn as any },
    );

    const tokenHash = this.hashToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const repo = manager
      ? manager.getRepository(RefreshToken)
      : this.refreshTokenRepository;

    const refreshTokenRecord = repo.create({
      userId,
      tokenHash,
      expiresAt,
      revoked: false,
      replacedByTokenHash: null,
    });

    await repo.save(refreshTokenRecord);
    return rawRefreshToken;
  }

  async revokeAllUserTokens(
    userId: string,
    manager?: EntityManager,
  ): Promise<void> {
    if (this.refreshTokenService) {
      await this.refreshTokenService.revokeAllUserTokens(userId, manager);
      return;
    }
    const repo = manager
      ? manager.getRepository(RefreshToken)
      : this.refreshTokenRepository;
    await repo.update({ userId, revoked: false }, { revoked: true });
  }

  async revokeToken(rawToken: string): Promise<void> {
    const tokenHash = this.hashToken(rawToken);
    await this.refreshTokenRepository.update(
      { tokenHash, revoked: false },
      { revoked: true },
    );
  }

  async validateAndRotate(
    rawToken: string,
  ): Promise<{
    access_token: string;
    refresh_token: string;
    branchId?: string | null;
    assignedBranchId?: string | null;
    branchIds?: string[];
    branch?: { id: string; code?: string | null; name?: string | null } | null;
    user?: any;
  }> {
    const refreshSecret =
      this.configService.get<string>('JWT_REFRESH_SECRET') ||
      this.configService.get<string>('JWT_SECRET') ||
      'default_secret';

    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(rawToken, {
        secret: refreshSecret,
      });
    } catch {
      throw new UnauthorizedException(
        'Refresh token inválido, alterado o expirado',
      );
    }

    if (payload.type !== 'refresh') {
      throw new UnauthorizedException(
        'El token provisto no es un refresh token',
      );
    }

    const tokenHash = this.hashToken(rawToken);

    const executeRotation = async (manager?: EntityManager) => {
      const tokenRepo = manager
        ? manager.getRepository(RefreshToken)
        : this.refreshTokenRepository;
      const userRepo = manager
        ? manager.getRepository(User)
        : this.userRepository;

      let tokenRecord: RefreshToken | null = null;
      if (typeof tokenRepo.createQueryBuilder === 'function') {
        const qb = tokenRepo.createQueryBuilder('rt');
        if (
          qb &&
          typeof qb.setLock === 'function' &&
          typeof qb.where === 'function' &&
          typeof qb.getOne === 'function'
        ) {
          tokenRecord = await qb
            .setLock('pessimistic_write')
            .where('rt.token_hash = :tokenHash', { tokenHash })
            .getOne();
        }
      }
      if (!tokenRecord) {
        tokenRecord = await tokenRepo.findOneBy({ tokenHash });
      }

      if (!tokenRecord) {
        throw new UnauthorizedException(
          'Refresh token no encontrado en el sistema',
        );
      }

      if (tokenRecord.revoked) {
        await this.revokeAllUserTokens(tokenRecord.userId);
        throw new UnauthorizedException(
          'Se ha detectado la reutilización de un token revocado. Todas las sesiones activas han sido invalidadas por seguridad.',
        );
      }

      if (new Date() > tokenRecord.expiresAt) {
        tokenRecord.revoked = true;
        await this.refreshTokenRepository.save(tokenRecord);
        throw new UnauthorizedException('El refresh token ha expirado');
      }

      const user = await userRepo.findOne({
        where: { id: tokenRecord.userId },
        relations: ['roles'],
      });
      if (!user || user.deletedAt) {
        throw new UnauthorizedException('Usuario no encontrado');
      }
      this.checkAccountStatus(user);

      const newRefreshToken = await this.issueRefreshToken(user.id, manager);
      const newTokenHash = this.hashToken(newRefreshToken);

      tokenRecord.revoked = true;
      tokenRecord.replacedByTokenHash = newTokenHash;
      await tokenRepo.save(tokenRecord);

      const branchScope = await this.resolveUserBranchScope(user);
      const newAccessToken = await this.issueAccessToken(user, branchScope);

      if (
        !branchScope.isPrivileged &&
        (branchScope.branchId !== null || branchScope.branchIds.length > 0)
      ) {
        return {
          access_token: newAccessToken,
          refresh_token: newRefreshToken,
          branchId: branchScope.branchId,
          assignedBranchId: branchScope.assignedBranchId,
          branchIds: branchScope.branchIds,
          branch: branchScope.branch,
          user: this.buildAuthUserResponse(user, branchScope),
        };
      }

      return {
        access_token: newAccessToken,
        refresh_token: newRefreshToken,
      };
    };

    if (
      this.dataSource &&
      typeof this.dataSource.transaction === 'function'
    ) {
      return this.dataSource.transaction(executeRotation);
    }

    return executeRotation();
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const executeChange = async (manager?: EntityManager) => {
      const userRepo = manager
        ? manager.getRepository(User)
        : this.userRepository;

      const qb = userRepo
        .createQueryBuilder('user')
        .addSelect('user.password_hash')
        .where('user.id = :userId', { userId });

      if (typeof qb.setLock === 'function') {
        qb.setLock('pessimistic_write');
      }

      const user = await qb.getOne();

      if (!user || user.deletedAt || !user.isActive) {
        throw new UnauthorizedException('Usuario no encontrado o inactivo');
      }

      const isCurrentPasswordValid = await bcrypt.compare(
        currentPassword,
        user.passwordHash,
      );
      if (!isCurrentPasswordValid) {
        throw new BadRequestException('La contraseña actual es incorrecta');
      }

      if (!PASSWORD_COMPLEXITY_REGEX.test(newPassword)) {
        throw new UnprocessableEntityException(
          'La nueva contraseña no cumple con la política de complejidad (mínimo 8 caracteres, mayúscula, minúscula, número y carácter especial)',
        );
      }

      const newHashedPassword = await bcrypt.hash(newPassword, 10);

      user.passwordHash = newHashedPassword;
      user.mustChangePassword = false;
      user.failedLoginAttempts = 0;
      user.lockedUntil = null;
      user.isBlocked = false;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await userRepo.save(user);

      await this.revokeAllUserTokens(user.id, manager);
    };

    if (
      this.dataSource &&
      typeof this.dataSource.transaction === 'function'
    ) {
      await this.dataSource.transaction(executeChange);
      return;
    }

    await executeChange();
  }

  private checkForgotPasswordRateLimit(identifier: string): void {
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const maxRequests = 3;

    // Purga periódica defensiva si el mapa supera 1,000 entradas para evitar memory leaks
    if (this.forgotPasswordRateLimitMap.size > 1000) {
      for (const [key, val] of this.forgotPasswordRateLimitMap.entries()) {
        if (now > val.resetAt) {
          this.forgotPasswordRateLimitMap.delete(key);
        }
      }
    }

    const record = this.forgotPasswordRateLimitMap.get(identifier);
    if (!record || now > record.resetAt) {
      this.forgotPasswordRateLimitMap.set(identifier, {
        count: 1,
        resetAt: now + windowMs,
      });
      return;
    }

    if (record.count >= maxRequests) {
      throw new HttpException(
        'Demasiadas solicitudes de recuperación de contraseña para este correo o IP. Por favor intente más tarde.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    record.count += 1;
  }

  /**
   * Solicitud de recuperación de contraseña (Forgot Password):
   * Rate limiting por IP/email, generación de token SHA-256 (30 min) y respuesta genérica HTTP 200.
   */
  async forgotPassword(
    email: string,
    ipAddress?: string,
  ): Promise<{ message: string }> {
    const normalizedEmail = email ? email.trim().toLowerCase() : '';
    // Normalizar IP detrás de proxies confiables (X-Forwarded-For: client, proxy1, proxy2)
    const cleanIp = ipAddress ? ipAddress.split(',')[0].trim() : undefined;
    if (cleanIp) {
      this.checkForgotPasswordRateLimit(`ip:${cleanIp}`);
    }
    if (normalizedEmail) {
      this.checkForgotPasswordRateLimit(`email:${normalizedEmail}`);
    }

    const user = await this.userRepository.findOneBy({
      email: normalizedEmail,
    });

    // 05.14: Si el usuario existe pero está inactivo, NO se emite token ni correo,
    // pero se retorna la misma respuesta genérica para evitar enumeración de cuentas.
    // Si está bloqueado (lockout), NO se altera su estado de bloqueo aquí; solo resetPassword lo desbloquea.
    if (user && user.isActive) {
      // 05.19: Invalidar tokens no usados previos para prevenir condiciones de carrera (política último válido)
      await this.passwordResetTokenRepository.update(
        { userId: user.id, used: false },
        { used: true },
      );

      const ttlMinutes =
        this.configService.get<number>(
          'PASSWORD_RESET_TOKEN_TTL_MINUTES',
          30,
        ) || 30;
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = this.hashToken(rawToken);
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

      const resetTokenRecord = this.passwordResetTokenRepository.create({
        userId: user.id,
        tokenHash,
        used: false,
        expiresAt,
      });
      await this.passwordResetTokenRepository.save(resetTokenRecord);

      // Despacho seguro a través de MailService
      if (this.mailService) {
        const correlationId = crypto.randomUUID();
        const fullName =
          `${user.firstName || ''} ${user.lastName || ''}`.trim() || undefined;

        try {
          const mailResponse = await this.mailService.sendPasswordResetEmail(
            user.email,
            rawToken,
            fullName,
            correlationId,
          );

          // 05.18: Registrar únicamente correlationId y providerMessageId sin datos confidenciales
          this.logger.log(
            `[AUTH FORGOT_PASSWORD] Correo de recuperación despachado. Status: ${mailResponse.status} | ProviderMessageId: ${mailResponse.providerMessageId} | CorrelationId: ${correlationId}`,
          );
        } catch (mailError: any) {
          // DoD: No dejar tokens activos inutilizables tras error de envío
          await this.passwordResetTokenRepository.delete({
            id: resetTokenRecord.id,
          });
          this.logger.error(
            `[AUTH FORGOT_PASSWORD FAILURE] Fallo al entregar correo de recuperación. CorrelationId: ${correlationId} | Code: ${mailError.code || 'UNKNOWN'} | Error: ${mailError.message}`,
          );
        }
      }
    }

    return {
      message:
        'Si el correo electrónico existe en nuestro sistema, se ha enviado un enlace para restablecer la contraseña.',
    };
  }

  /**
   * Restablecimiento de contraseña con token de un solo uso.
   */
  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    if (!token || typeof token !== 'string' || token.trim().length < 32) {
      throw new BadRequestException(
        'Token de recuperación inválido, revocado o expirado',
      );
    }

    if (!PASSWORD_COMPLEXITY_REGEX.test(newPassword)) {
      throw new UnprocessableEntityException(
        'La nueva contraseña no cumple con la política de complejidad (mínimo 8 caracteres, mayúscula, minúscula, número y carácter especial)',
      );
    }

    const tokenHash = this.hashToken(token.trim());
    const now = new Date();

    const executeReset = async (manager: any) => {
      // 06.07: Bloqueo pesimista SELECT ... FOR UPDATE sobre el token para evitar consumo concurrente
      const tokenRepo = manager
        ? manager.getRepository(PasswordResetToken)
        : this.passwordResetTokenRepository;
      const userRepo = manager
        ? manager.getRepository(User)
        : this.userRepository;
      const refreshRepo = manager
        ? manager.getRepository(RefreshToken)
        : this.refreshTokenRepository;

      let tokenRecord: PasswordResetToken | null = null;

      if (tokenRepo.createQueryBuilder) {
        tokenRecord = await tokenRepo
          .createQueryBuilder('token')
          .setLock('pessimistic_write')
          .where('token.token_hash = :tokenHash', { tokenHash })
          .getOne();
      } else {
        tokenRecord = await tokenRepo.findOneBy({ tokenHash });
      }

      if (!tokenRecord || tokenRecord.used || now > tokenRecord.expiresAt) {
        throw new BadRequestException(
          'Token de recuperación inválido, revocado o expirado',
        );
      }

      // 06.05: Comprobar existencia y estado del usuario
      const user = await userRepo.findOneBy({
        id: tokenRecord.userId,
      });

      if (!user) {
        throw new BadRequestException(
          'Token de recuperación inválido, revocado o expirado',
        );
      }

      if (!user.isActive) {
        throw new UnauthorizedException(
          'La cuenta asociada se encuentra inactiva',
        );
      }

      // 06.09: Hashing seguro con bcrypt (coste 10)
      const newHashedPassword = await bcrypt.hash(newPassword, 10);

      // 06.11 & 06.12 & 06.13:
      // - Actualizar contraseña y limpiar mustChangePassword
      // - Incrementar tokenVersion para invalidar access tokens (JwtStrategy)
      // - PRESERVAR isBlocked y lockedUntil (respetar el bloqueo administrativo)
      // - PRESERVAR failedLoginAttempts si el usuario está bloqueado
      user.passwordHash = newHashedPassword;
      user.mustChangePassword = false;
      user.tokenVersion = (user.tokenVersion || 0) + 1;

      if (!user.isBlocked && (!user.lockedUntil || user.lockedUntil <= now)) {
        user.failedLoginAttempts = 0;
      }

      await userRepo.save(user);

      // 06.08: Marcar used = true en la misma transacción
      tokenRecord.used = true;
      await tokenRepo.save(tokenRecord);

      // 06.14: Invalidar cualquier otro token de recuperación del usuario
      await tokenRepo.update({ userId: user.id, used: false }, { used: true });

      // 06.10: Revocación real de refresh tokens en la misma transacción
      await this.revokeAllUserTokens(user.id, manager);
    };

    if (this.dataSource && typeof this.dataSource.transaction === 'function') {
      await this.dataSource.transaction(executeReset);
    } else {
      await executeReset(null);
    }

    return { message: 'Contraseña restablecida exitosamente' };
  }
}
