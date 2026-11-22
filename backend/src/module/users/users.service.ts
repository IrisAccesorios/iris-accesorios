import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, DataSource, ILike } from 'typeorm';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';
import { User } from './entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { UserModulePermission } from './entities/user-module-permission.entity';
import { AssignRolesDto } from './dto/assign-roles.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ReplaceUserModulePermissionsDto } from './dto/replace-user-module-permissions.dto';
import { RefreshTokenService } from '../auth/services/refresh-token.service';
import { MailService } from '../mail/services/mail.service';
import { ModuleCode } from './enums/module-code.enum';
import {
  MODULE_DEFINITIONS,
  normalizeModuleCode,
} from '../permissions/constants/module-catalog.constant';
import { PASSWORD_COMPLEXITY_REGEX } from '../auth/dto/change-password.dto';

export function generateSecureTemporaryPassword(length = 16): string {
  const lowercase = 'abcdefghijklmnopqrstuvwxyz';
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const digits = '0123456789';
  const symbols = '!@#$%^&*()_+-=[]{}|;:,.<>?';
  const allChars = lowercase + uppercase + digits + symbols;

  let password = '';
  do {
    const requiredChars = [
      lowercase[crypto.randomBytes(1)[0] % lowercase.length],
      uppercase[crypto.randomBytes(1)[0] % uppercase.length],
      digits[crypto.randomBytes(1)[0] % digits.length],
      symbols[crypto.randomBytes(1)[0] % symbols.length],
    ];

    const targetLength = Math.max(length, 12);
    const remainingLength = targetLength - requiredChars.length;
    const randomBytes = crypto.randomBytes(remainingLength);
    const remainingChars: string[] = [];
    for (let i = 0; i < remainingLength; i++) {
      remainingChars.push(allChars[randomBytes[i] % allChars.length]);
    }

    const passwordArray = [...requiredChars, ...remainingChars];
    for (let i = passwordArray.length - 1; i > 0; i--) {
      const j = crypto.randomBytes(1)[0] % (i + 1);
      [passwordArray[i], passwordArray[j]] = [passwordArray[j], passwordArray[i]];
    }

    password = passwordArray.join('');
  } while (!PASSWORD_COMPLEXITY_REGEX.test(password));

  return password;
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(PasswordResetToken)
    private readonly passwordResetTokenRepository: Repository<PasswordResetToken>,
    @InjectRepository(UserModulePermission)
    private readonly userModulePermissionRepository: Repository<UserModulePermission>,
    private readonly dataSource: DataSource,
    private readonly refreshTokenService: RefreshTokenService,
    @Optional()
    private readonly mailService?: MailService,
  ) {}

  private isActorPrivileged(currentUser?: any): boolean {
    if (!currentUser) return false;
    const actorRoles: string[] = Array.isArray(currentUser.roles)
      ? currentUser.roles.map((r: any) =>
          typeof r === 'string' ? r : r?.name || '',
        )
      : currentUser.rol
        ? [currentUser.rol]
        : [];
    return actorRoles.some((r) => {
      const upper = r.trim().toUpperCase();
      return upper === 'ADMIN' || upper === 'SUPERADMIN';
    });
  }

  async create(createUserDto: CreateUserDto, currentUser?: any) {
    const normalizedEmail = createUserDto.email.trim().toLowerCase();
    const normalizedUsername = createUserDto.username
      ? createUserDto.username.trim().toLowerCase()
      : normalizedEmail.split('@')[0];

    const existingUser = await this.userRepository.findOne({
      where: { email: normalizedEmail },
    });
    if (existingUser) {
      throw new ConflictException('El correo electrónico ya está registrado');
    }

    const existingUsername = await this.userRepository.findOne({
      where: { username: ILike(normalizedUsername) },
    });
    if (existingUsername) {
      throw new ConflictException('El nombre de usuario ya está registrado');
    }

    const temporaryPassword = generateSecureTemporaryPassword(16);
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);

    const { savedUser } = await this.dataSource.transaction(
      async (manager) => {
        const userRepo = manager.getRepository(User);
        const roleRepo = manager.getRepository(Role);
        const umpRepo = manager.getRepository(UserModulePermission);

        const doubleCheckEmail = await userRepo.findOne({
          where: { email: normalizedEmail },
        });
        if (doubleCheckEmail) {
          throw new ConflictException('El correo electrónico ya está registrado');
        }

        const doubleCheckUsername = await userRepo.findOne({
          where: { username: ILike(normalizedUsername) },
        });
        if (doubleCheckUsername) {
          throw new ConflictException('El nombre de usuario ya está registrado');
        }

        const roles = await roleRepo.findBy({
          id: In(createUserDto.roleIds),
        });
        if (roles.length !== createUserDto.roleIds.length) {
          throw new NotFoundException(
            'Uno o más roles especificados no fueron encontrados',
          );
        }

        const hasPrivilegedRole = roles.some(
          (r) => r.name === 'ADMIN' || r.name === 'SUPERADMIN',
        );
        if (hasPrivilegedRole && !this.isActorPrivileged(currentUser)) {
          throw new ForbiddenException(
            'Operación denegada: No posees privilegios para asignar roles administrativos.',
          );
        }

        const user = userRepo.create({
          firstName: createUserDto.firstName.trim(),
          lastName: createUserDto.lastName.trim(),
          email: normalizedEmail,
          username: normalizedUsername,
          phone: createUserDto.phone ? createUserDto.phone.trim() : null,
          passwordHash,
          isActive: true,
          mustChangePassword: true,
          failedLoginAttempts: 0,
          isBlocked: false,
          lockedUntil: null,
          roles,
        });

        let saved: User;
        try {
          saved = await userRepo.save(user);
        } catch (dbError: any) {
          if (dbError?.code === '23505') {
            const detail = (
              dbError.detail ||
              dbError.message ||
              dbError.constraint ||
              ''
            ).toLowerCase();
            if (
              detail.includes('username') ||
              detail.includes('uq_users_lower_username')
            ) {
              throw new ConflictException(
                'El nombre de usuario ya está registrado',
              );
            }
            if (detail.includes('email')) {
              throw new ConflictException(
                'El correo electrónico ya está registrado',
              );
            }
          }
          throw dbError;
        }

        const assignedModules: string[] = [];
        if (
          createUserDto.modulePermissions &&
          createUserDto.modulePermissions.length > 0
        ) {
          const uniqueModules = Array.from(
            new Set(createUserDto.modulePermissions),
          );
          for (const rawCode of uniqueModules) {
            const normalizedCode = normalizeModuleCode(rawCode);
            if (!normalizedCode) {
              throw new BadRequestException(
                `Código de módulo inválido: ${rawCode}`,
              );
            }
            const ump = umpRepo.create({
              userId: saved.id,
              moduleCode: normalizedCode,
            });
            await umpRepo.save(ump);
            assignedModules.push(normalizedCode);
          }
        }

        (saved as any).modulePermissions = assignedModules;

        this.logger.log(
          JSON.stringify({
            event: 'USER_CREATED',
            actorId: currentUser?.id || currentUser?.userId || 'SYSTEM',
            targetUserId: saved.id,
            roles: roles.map((r) => r.name),
            addedPermissions: assignedModules,
            removedPermissions: [],
            timestamp: new Date().toISOString(),
          }),
        );

        return { savedUser: saved };
      },
    );

    let invitationSent = false;
    if (this.mailService) {
      const correlationId = crypto.randomUUID();
      const fullName =
        `${savedUser.firstName || ''} ${savedUser.lastName || ''}`.trim() ||
        undefined;

      try {
        const mailResponse = await this.mailService.sendUserInvitationEmail(
          savedUser.email,
          temporaryPassword,
          fullName,
          correlationId,
        );
        invitationSent = true;
        this.logger.log(
          `[USER ONBOARDING] Invitación enviada exitosamente a ${savedUser.email} (id: ${savedUser.id}). Status: ${mailResponse.status} | CorrelationId: ${correlationId}`,
        );
      } catch (mailError: any) {
        this.logger.error(
          `[USER ONBOARDING FAILURE] Fallo al entregar correo de credenciales a ${savedUser.email}. CorrelationId: ${correlationId} | Error: ${mailError.message}`,
        );
        throw mailError;
      }
    }

    const { passwordHash: _, ...userWithoutPassword } = savedUser;

    return {
      user: userWithoutPassword,
      invitationSent,
    };
  }

  async findAll(
    page: number = 1,
    limit: number = 10,
    filters?: {
      search?: string;
      email?: string;
      isActive?: boolean;
      roleId?: string;
    },
  ) {
    const skip = (page - 1) * limit;
    const queryBuilder = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.roles', 'role')
      .leftJoinAndSelect('user.modulePermissions', 'modulePermission');

    if (filters) {
      if (filters.search) {
        queryBuilder.andWhere(
          '(LOWER(user.firstName) LIKE LOWER(:search) OR LOWER(user.lastName) LIKE LOWER(:search) OR LOWER(user.email) LIKE LOWER(:search))',
          { search: `%${filters.search}%` },
        );
      }

      if (filters.email) {
        queryBuilder.andWhere('LOWER(user.email) LIKE LOWER(:email)', {
          email: `%${filters.email}%`,
        });
      }

      if (filters.isActive !== undefined) {
        queryBuilder.andWhere('user.isActive = :isActive', {
          isActive: filters.isActive,
        });
      }

      if (filters.roleId) {
        queryBuilder.andWhere('role.id = :roleId', {
          roleId: filters.roleId,
        });
      }
    }

    queryBuilder.skip(skip).take(limit).orderBy('user.createdAt', 'DESC');

    const [users, total] = await queryBuilder.getManyAndCount();
    const totalPages = Math.ceil(total / limit);

    const serializedUsers = users.map((u) => {
      const { passwordHash: _, ...rest } = u;
      return {
        ...rest,
        modulePermissions:
          u.modulePermissions?.map((mp) => mp.moduleCode) || [],
      };
    });

    return {
      users: serializedUsers,
      meta: {
        total,
        page,
        limit,
        totalPages,
      },
    };
  }

  async findOne(id: string) {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['roles', 'roles.permissions', 'modulePermissions'],
    });

    if (!user) {
      throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
    }

    const permissionsSet = new Set<string>();
    if (user.roles) {
      for (const role of user.roles) {
        if (role.permissions) {
          for (const perm of role.permissions) {
            permissionsSet.add(perm.code);
          }
        }
      }
    }

    const { passwordHash: _, ...userWithoutPassword } = user;

    return {
      ...userWithoutPassword,
      modulePermissions:
        user.modulePermissions?.map((mp) => mp.moduleCode) || [],
      permissions: Array.from(permissionsSet),
    };
  }

  async isLastActiveSuperadmin(userId: string): Promise<boolean> {
    const user = await this.userRepository.findOne({
      where: { id: userId, isActive: true },
      relations: ['roles'],
    });

    if (!user) {
      return false;
    }

    const isSuperAdmin = user.roles.some((role) => role.name === 'SUPERADMIN');
    if (!isSuperAdmin) {
      return false;
    }

    const activeSuperadminsCount = await this.userRepository
      .createQueryBuilder('user')
      .innerJoin('user.roles', 'role', 'role.name = :roleName', {
        roleName: 'SUPERADMIN',
      })
      .where('user.isActive = :isActive', { isActive: true })
      .getCount();

    return activeSuperadminsCount === 1;
  }

  async assignRoles(
    userId: string,
    assignRolesDto: AssignRolesDto,
    currentUser?: any,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const userRepo = manager.getRepository(User);
      const roleRepo = manager.getRepository(Role);

      const user = await userRepo.findOne({
        where: { id: userId },
        relations: ['roles'],
      });

      if (!user) {
        throw new NotFoundException(`Usuario con ID ${userId} no encontrado`);
      }

      const roles = await roleRepo.findBy({ id: In(assignRolesDto.roleIds) });
      if (roles.length !== assignRolesDto.roleIds.length) {
        throw new NotFoundException(
          'Uno o más roles especificados no fueron encontrados',
        );
      }

      const isAssigningPrivileged = roles.some(
        (r) => r.name === 'ADMIN' || r.name === 'SUPERADMIN',
      );
      if (isAssigningPrivileged && !this.isActorPrivileged(currentUser)) {
        throw new ForbiddenException(
          'Operación denegada: No posees privilegios para asignar roles administrativos.',
        );
      }

      // Regla de seguridad: protección de no degradar al único SUPERADMIN activo
      const isLastSuper = await this.isLastActiveSuperadmin(userId);
      if (isLastSuper) {
        const containsSuperAdmin = roles.some(
          (role) => role.name === 'SUPERADMIN',
        );
        if (!containsSuperAdmin) {
          throw new ConflictException(
            'Operación rechazada: No se puede remover el rol SUPERADMIN del último administrador activo en el sistema.',
          );
        }
      }

      user.roles = roles;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await userRepo.save(user);

      this.logger.log(
        JSON.stringify({
          event: 'USER_ROLES_ASSIGNED',
          actorId: currentUser?.id || currentUser?.userId || 'SYSTEM',
          targetUserId: userId,
          roles: roles.map((r) => r.name),
          timestamp: new Date().toISOString(),
        }),
      );
    });

    return this.findOne(userId);
  }

  async update(id: string, updateUserDto: UpdateUserDto, currentUser?: any) {
    return this.dataSource.transaction(async (manager) => {
      const userRepo = manager.getRepository(User);
      const roleRepo = manager.getRepository(Role);
      const umpRepo = manager.getRepository(UserModulePermission);

      const user = await userRepo.findOne({
        where: { id },
        relations: ['roles', 'modulePermissions'],
      });

      if (!user) {
        throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
      }

      if (
        updateUserDto.email &&
        updateUserDto.email.trim().toLowerCase() !== user.email.toLowerCase()
      ) {
        const normalizedEmail = updateUserDto.email.trim().toLowerCase();
        const existingUser = await userRepo.findOne({
          where: { email: normalizedEmail },
        });
        if (existingUser) {
          throw new ConflictException(
            'El correo electrónico ya está registrado',
          );
        }
        user.email = normalizedEmail;
      }

      if (updateUserDto.firstName !== undefined) {
        user.firstName = updateUserDto.firstName.trim();
      }

      if (updateUserDto.lastName !== undefined) {
        user.lastName = updateUserDto.lastName.trim();
      }

      if (updateUserDto.phone !== undefined) {
        user.phone = updateUserDto.phone ? updateUserDto.phone.trim() : null;
      }

      if (
        updateUserDto.isActive !== undefined &&
        updateUserDto.isActive !== user.isActive
      ) {
        if (updateUserDto.isActive === false) {
          const isLastSuper = await this.isLastActiveSuperadmin(id);
          if (isLastSuper) {
            throw new ConflictException(
              'Operación rechazada: No se puede desactivar al último administrador activo en el sistema.',
            );
          }
          user.tokenVersion = (user.tokenVersion || 0) + 1;
          await this.refreshTokenService.revokeAllUserTokens(id);
        }
        user.isActive = updateUserDto.isActive;
      }

      let rolesChanged = false;
      let newRolesNames: string[] = user.roles?.map((r) => r.name) || [];
      if (updateUserDto.roleIds !== undefined) {
        const roles = await roleRepo.findBy({
          id: In(updateUserDto.roleIds),
        });
        if (roles.length !== updateUserDto.roleIds.length) {
          throw new NotFoundException(
            'Uno o más roles especificados no fueron encontrados',
          );
        }

        const isAssigningPrivileged = roles.some(
          (r) => r.name === 'ADMIN' || r.name === 'SUPERADMIN',
        );
        if (isAssigningPrivileged && !this.isActorPrivileged(currentUser)) {
          throw new ForbiddenException(
            'Operación denegada: No posees privilegios para asignar roles administrativos.',
          );
        }

        const isLastSuper = await this.isLastActiveSuperadmin(id);
        if (isLastSuper) {
          const containsSuperAdmin = roles.some(
            (role) => role.name === 'SUPERADMIN',
          );
          if (!containsSuperAdmin) {
            throw new ConflictException(
              'Operación rechazada: No se puede remover el rol SUPERADMIN del último administrador activo en el sistema.',
            );
          }
        }

        rolesChanged = true;
        newRolesNames = roles.map((r) => r.name);
        user.roles = roles;
        user.tokenVersion = (user.tokenVersion || 0) + 1;
      }

      // Semántica PATCH: undefined conserva permisos previos; [] revoca todos; [...] reemplaza atómicamente
      let addedPermissions: string[] = [];
      let removedPermissions: string[] = [];
      if (updateUserDto.modulePermissions !== undefined) {
        const existingPermissions = (user.modulePermissions || []).map(
          (p) => p.moduleCode,
        );

        const targetCodesSet = new Set<ModuleCode>();
        for (const code of updateUserDto.modulePermissions) {
          const normalized = normalizeModuleCode(code);
          if (!normalized) {
            throw new BadRequestException(
              `Código de módulo inválido: ${code}`,
            );
          }
          targetCodesSet.add(normalized);
        }
        const targetCodes = Array.from(targetCodesSet);

        addedPermissions = targetCodes.filter(
          (c) => !existingPermissions.includes(c),
        );
        removedPermissions = existingPermissions.filter(
          (c) => !targetCodes.includes(c),
        );

        if (addedPermissions.length > 0 || removedPermissions.length > 0) {
          user.tokenVersion = (user.tokenVersion || 0) + 1;

          if (removedPermissions.length > 0) {
            await umpRepo.delete({
              userId: id,
              moduleCode: In(removedPermissions as any),
            });
          }

          if (addedPermissions.length > 0) {
            const entitiesToInsert = addedPermissions.map((code) => ({
              userId: id,
              moduleCode: code as ModuleCode,
            }));
            await manager
              .createQueryBuilder()
              .insert()
              .into(UserModulePermission)
              .values(entitiesToInsert)
              .orIgnore()
              .execute();
          }
        }
      }

      delete (user as any).modulePermissions;
      await userRepo.save(user);

      this.logger.log(
        JSON.stringify({
          event: 'USER_UPDATED',
          actorId: currentUser?.id || currentUser?.userId || 'SYSTEM',
          targetUserId: id,
          roles: newRolesNames,
          rolesChanged,
          addedPermissions,
          removedPermissions,
          timestamp: new Date().toISOString(),
        }),
      );

      const updatedUser = await userRepo.findOne({
        where: { id },
        relations: ['roles', 'roles.permissions', 'modulePermissions'],
      });

      const permissionsSet = new Set<string>();
      if (updatedUser?.roles) {
        for (const role of updatedUser.roles) {
          if (role.permissions) {
            for (const perm of role.permissions) {
              permissionsSet.add(perm.code);
            }
          }
        }
      }

      const { passwordHash: _, ...safeUpdated } = updatedUser!;
      return {
        ...safeUpdated,
        modulePermissions:
          updatedUser?.modulePermissions?.map((mp) => mp.moduleCode) || [],
        permissions: Array.from(permissionsSet),
      };
    });
  }

  async remove(id: string, currentUser?: any) {
    const removedUser = await this.dataSource.transaction(async (manager) => {
      const userRepo = manager.getRepository(User);

      const user = await userRepo.findOne({ where: { id } });
      if (!user) {
        throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
      }

      const isLastSuper = await this.isLastActiveSuperadmin(id);
      if (isLastSuper) {
        throw new ConflictException(
          'Operación rechazada: No se puede eliminar o desactivar al último administrador activo en el sistema.',
        );
      }

      user.isActive = false;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await userRepo.save(user);
      return userRepo.softRemove(user);
    });

    await this.refreshTokenService.revokeAllUserTokens(id);

    this.logger.log(
      JSON.stringify({
        event: 'USER_DELETED',
        actorId: currentUser?.id || currentUser?.userId || 'SYSTEM',
        targetUserId: id,
        timestamp: new Date().toISOString(),
      }),
    );

    return removedUser;
  }

  async resendInvitation(
    id: string,
    currentUser?: any,
  ): Promise<{ invitationSent: boolean }> {
    const user = await this.userRepository.findOne({
      where: { id },
    });
    if (!user) {
      throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
    }

    await this.passwordResetTokenRepository.update(
      { userId: user.id, used: false },
      { used: true },
    );

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto
      .createHash('sha256')
      .update(rawToken)
      .digest('hex');
    const ttlHours = 24;
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    const resetTokenRecord = this.passwordResetTokenRepository.create({
      userId: user.id,
      tokenHash,
      used: false,
      expiresAt,
    });
    await this.passwordResetTokenRepository.save(resetTokenRecord);

    let invitationSent = false;
    if (this.mailService) {
      const correlationId = crypto.randomUUID();
      const fullName =
        `${user.firstName || ''} ${user.lastName || ''}`.trim() || undefined;

      try {
        const mailResponse = await this.mailService.sendUserInvitationEmail(
          user.email,
          rawToken,
          fullName,
          correlationId,
        );
        invitationSent = true;
        this.logger.log(
          `[USER ONBOARDING] Reenvío de invitación exitoso a ${user.email} (id: ${user.id}). Status: ${mailResponse.status} | CorrelationId: ${correlationId}`,
        );
      } catch (mailError: any) {
        this.logger.error(
          `[USER ONBOARDING FAILURE] Fallo al reenviar invitación a ${user.email}. CorrelationId: ${correlationId} | Error: ${mailError.message}`,
        );
      }
    }

    return { invitationSent };
  }

  async generateTemporaryPassword(
    id: string,
    currentUser?: any,
  ): Promise<{ invitationSent: boolean }> {
    return this.resendInvitation(id, currentUser);
  }

  async unlockUser(id: string, currentUser?: any): Promise<User> {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['roles'],
    });
    if (!user) {
      throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    user.isBlocked = false;
    user.isActive = true;

    const saved = await this.userRepository.save(user);

    this.logger.log(
      JSON.stringify({
        event: 'USER_UNLOCKED',
        actorId: currentUser?.id || currentUser?.userId || 'SYSTEM',
        targetUserId: id,
        timestamp: new Date().toISOString(),
      }),
    );

    return saved;
  }

  async unlockAndResetPassword(
    id: string,
    currentUser?: any,
  ): Promise<{ user: User; invitationSent: boolean }> {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['roles'],
    });
    if (!user) {
      throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    user.isBlocked = false;
    user.isActive = true;
    user.mustChangePassword = true;

    await this.passwordResetTokenRepository.update(
      { userId: user.id, used: false },
      { used: true },
    );

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto
      .createHash('sha256')
      .update(rawToken)
      .digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    const resetTokenRecord = this.passwordResetTokenRepository.create({
      userId: user.id,
      tokenHash,
      used: false,
      expiresAt,
    });
    await this.passwordResetTokenRepository.save(resetTokenRecord);

    const savedUser = await this.userRepository.save(user);

    let invitationSent = false;
    if (this.mailService) {
      const correlationId = crypto.randomUUID();
      const fullName =
        `${savedUser.firstName || ''} ${savedUser.lastName || ''}`.trim() ||
        undefined;

      try {
        const mailResponse = await this.mailService.sendPasswordResetEmail(
          savedUser.email,
          rawToken,
          fullName,
          correlationId,
        );
        invitationSent = true;
        this.logger.log(
          `[USER UNLOCKED AND RESET] Usuario ${savedUser.email} (id: ${savedUser.id}) desbloqueado administrativamente y enlace de restablecimiento enviado. Status: ${mailResponse.status} | CorrelationId: ${correlationId}`,
        );
      } catch (mailError: any) {
        this.logger.error(
          `[USER UNLOCK_RESET FAILURE] Fallo al despachar correo de restablecimiento tras desbloqueo a ${savedUser.email}. CorrelationId: ${correlationId} | Error: ${mailError.message}`,
        );
      }
    }

    return {
      user: savedUser,
      invitationSent,
    };
  }

  getModulePermissionsCatalog(): Array<{
    code: string;
    label: string;
    description: string;
  }> {
    return MODULE_DEFINITIONS.map((def) => ({
      code: def.code,
      label: def.label,
      description: def.description,
    }));
  }

  async getUserModulePermissions(userId: string): Promise<{
    userId: string;
    visualRoles: string[];
    isPrivileged: boolean;
    assignedModules: string[];
    modules: Array<{
      moduleCode: string;
      label: string;
      description: string;
      enabled: boolean;
    }>;
  }> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['roles', 'modulePermissions'],
      withDeleted: false,
    });

    if (!user) {
      throw new NotFoundException(
        `Usuario con ID ${userId} no encontrado o ha sido dado de baja`,
      );
    }

    const visualRoles = (user.roles || []).map((r) => r.name);
    const isPrivileged = this.isActorPrivileged(user);
    const assignedSet = new Set(
      (user.modulePermissions || []).map((mp) => mp.moduleCode),
    );

    const modules = MODULE_DEFINITIONS.map((def) => ({
      moduleCode: def.code,
      label: def.label,
      description: def.description,
      enabled: isPrivileged || assignedSet.has(def.code),
    }));

    return {
      userId: user.id,
      visualRoles,
      isPrivileged,
      assignedModules: Array.from(assignedSet).sort(),
      modules,
    };
  }

  async replaceUserModulePermissions(
    userId: string,
    dto: ReplaceUserModulePermissionsDto,
    currentUser?: any,
  ): Promise<{
    userId: string;
    visualRoles: string[];
    isPrivileged: boolean;
    assignedModules: string[];
    modules: Array<{
      moduleCode: string;
      label: string;
      description: string;
      enabled: boolean;
    }>;
    diff: {
      added: string[];
      removed: string[];
      unchanged: boolean;
    };
  }> {
    for (const rawCode of dto.modulePermissions || []) {
      const normalized = normalizeModuleCode(rawCode);
      if (!normalized) {
        throw new BadRequestException(
          `El código de módulo '${rawCode}' no pertenece al catálogo canónico admitido`,
        );
      }
    }

    return this.dataSource.transaction(async (manager) => {
      // Bloqueo pesimista FOR UPDATE exclusivamente sobre la entidad principal User (sin outer joins)
      const user = await manager.findOne(User, {
        where: { id: userId },
        lock: { mode: 'pessimistic_write' },
        withDeleted: false,
      });

      if (!user) {
        throw new NotFoundException(
          `Usuario con ID ${userId} no encontrado o ha sido dado de baja`,
        );
      }

      // Carga separada de relaciones dentro de la transacción protegida por el lock
      const userRelations = await manager.findOne(User, {
        where: { id: userId },
        relations: ['roles', 'modulePermissions'],
        withDeleted: false,
      });

      user.roles = userRelations?.roles || [];
      const currentPermissions = userRelations?.modulePermissions || [];

      if (this.isActorPrivileged(user)) {
        throw new ForbiddenException(
          'No se pueden modificar permisos de módulo para cuentas con roles privilegiados (ADMIN o SUPERADMIN)',
        );
      }

      const existingCodes = currentPermissions
        .map((mp) => normalizeModuleCode(mp.moduleCode))
        .filter((c): c is ModuleCode => Boolean(c));
      const beforeSet = new Set<string>(existingCodes);

      const afterCodes = Array.from(
        new Set(
          (dto.modulePermissions || [])
            .map((c) => normalizeModuleCode(c))
            .filter((c): c is ModuleCode => Boolean(c)),
        ),
      );
      const afterSet = new Set<string>(afterCodes);

      const before = Array.from(beforeSet).sort();
      const after = Array.from(afterSet).sort();

      const added = after.filter((code) => !beforeSet.has(code));
      const removed = before.filter((code) => !afterSet.has(code));
      const hasChanges = added.length > 0 || removed.length > 0;

      // Operaciones directas sobre UserModulePermission y update escalar sobre User para evitar que TypeORM sincronice OneToMany ejecutando SET user_id = NULL
      if (removed.length > 0) {
        await manager.delete(UserModulePermission, {
          userId: user.id,
          moduleCode: In(removed as ModuleCode[]),
        });
      }

      if (added.length > 0) {
        const entitiesToInsert = added.map((code) => ({
          userId: user.id,
          moduleCode: code as ModuleCode,
        }));
        await manager
          .createQueryBuilder()
          .insert()
          .into(UserModulePermission)
          .values(entitiesToInsert)
          .orIgnore()
          .execute();
      }

      if (hasChanges) {
        const nextTokenVersion = (user.tokenVersion || 0) + 1;
        user.tokenVersion = nextTokenVersion;
        await manager.update(User, { id: user.id }, { tokenVersion: nextTokenVersion });
      }

      this.logger.log(
        JSON.stringify({
          event: 'USER_MODULE_PERMISSIONS_REPLACED',
          targetUserId: user.id,
          actorId: currentUser?.id || currentUser?.sub || 'system',
          added,
          removed,
          resultingCount: after.length,
          tokenVersionIncremented: hasChanges,
          timestamp: new Date().toISOString(),
        }),
      );

      const visualRoles = (user.roles || []).map((r) => r.name);
      const isPrivileged = false;

      const modules = MODULE_DEFINITIONS.map((def) => ({
        moduleCode: def.code,
        label: def.label,
        description: def.description,
        enabled: afterSet.has(def.code),
      }));

      return {
        userId: user.id,
        visualRoles,
        isPrivileged,
        assignedModules: after,
        modules,
        diff: {
          added,
          removed,
          unchanged: !hasChanges,
        },
      };
    });
  }
}
