import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, DataSource, Raw, EntityManager } from 'typeorm';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';
import { User } from './entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { UserModulePermission } from './entities/user-module-permission.entity';
import { AssignRolesDto } from './dto/assign-roles.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ReplaceUserModulePermissionsDto } from './dto/replace-user-module-permissions.dto';
import { RefreshTokenService } from '../auth/services/refresh-token.service';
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
      lowercase[crypto.randomInt(lowercase.length)],
      uppercase[crypto.randomInt(uppercase.length)],
      digits[crypto.randomInt(digits.length)],
      symbols[crypto.randomInt(symbols.length)],
    ];

    const targetLength = Math.max(length, 12);
    const remainingLength = targetLength - requiredChars.length;
    const remainingChars: string[] = [];
    for (let i = 0; i < remainingLength; i++) {
      remainingChars.push(allChars[crypto.randomInt(allChars.length)]);
    }

    const passwordArray = [...requiredChars, ...remainingChars];
    for (let i = passwordArray.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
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

  private async findExistingByEmail(
    userRepo: Repository<User>,
    normalizedEmail: string,
  ): Promise<User | null> {
    if (typeof userRepo.createQueryBuilder === 'function') {
      const qb = userRepo.createQueryBuilder('user');
      if (
        qb &&
        typeof qb.withDeleted === 'function' &&
        typeof qb.where === 'function' &&
        typeof qb.getOne === 'function'
      ) {
        return qb
          .withDeleted()
          .where('LOWER(user.email) = :email', { email: normalizedEmail })
          .getOne();
      }
    }
    return userRepo.findOne({
      where: {
        email: Raw((alias) => `LOWER(${alias}) = :email`, {
          email: normalizedEmail,
        }),
      },
      withDeleted: true,
    });
  }

  private async findExistingByUsername(
    userRepo: Repository<User>,
    normalizedUsername: string,
  ): Promise<User | null> {
    if (typeof userRepo.createQueryBuilder === 'function') {
      const qb = userRepo.createQueryBuilder('user');
      if (
        qb &&
        typeof qb.withDeleted === 'function' &&
        typeof qb.where === 'function' &&
        typeof qb.getOne === 'function'
      ) {
        return qb
          .withDeleted()
          .where('LOWER(user.username) = :username', {
            username: normalizedUsername,
          })
          .getOne();
      }
    }
    return userRepo.findOne({
      where: {
        username: Raw((alias) => `LOWER(${alias}) = :username`, {
          username: normalizedUsername,
        }),
      },
      withDeleted: true,
    });
  }

  private mapUniqueConstraintError(dbError: any): never {
    const constraint = String(
      dbError?.constraint || dbError?.driverError?.constraint || '',
    ).toLowerCase();
    const detail = String(
      dbError?.detail || dbError?.driverError?.detail || dbError?.message || '',
    ).toLowerCase();

    if (
      constraint === 'uq_users_lower_username' ||
      constraint.includes('username') ||
      detail.includes('uq_users_lower_username') ||
      detail.includes('username')
    ) {
      throw new ConflictException({
        code: 'USERNAME_ALREADY_EXISTS',
        message: 'El nombre de usuario ya está registrado',
      });
    }

    if (
      constraint === 'uq_97672ac88f789774dd47f7c8be3' ||
      constraint.includes('email') ||
      detail.includes('email')
    ) {
      throw new ConflictException({
        code: 'EMAIL_ALREADY_EXISTS',
        message: 'El correo electrónico ya está registrado',
      });
    }

    throw dbError;
  }

  async create(
    createUserDto: CreateUserDto,
    currentUser?: any,
  ): Promise<{ user: Omit<User, 'passwordHash'>; temporaryPassword: string }> {
    const normalizedFirstName =
      typeof createUserDto.firstName === 'string'
        ? createUserDto.firstName.trim()
        : '';
    const normalizedLastName =
      typeof createUserDto.lastName === 'string'
        ? createUserDto.lastName.trim()
        : '';
    if (!normalizedFirstName || !normalizedLastName) {
      throw new BadRequestException('El nombre y apellido son obligatorios');
    }

    const normalizedEmail =
      typeof createUserDto.email === 'string'
        ? createUserDto.email.trim().toLowerCase()
        : '';
    if (!normalizedEmail) {
      throw new BadRequestException('El correo electrónico es obligatorio');
    }

    const normalizedUsername =
      typeof createUserDto.username === 'string'
        ? createUserDto.username.trim().toLowerCase()
        : '';
    if (
      !normalizedUsername ||
      normalizedUsername.length < 3 ||
      normalizedUsername.length > 50 ||
      !/^[a-z0-9._-]+$/.test(normalizedUsername)
    ) {
      throw new BadRequestException(
        'El nombre de usuario es obligatorio y debe tener entre 3 y 50 caracteres válidos',
      );
    }

    const normalizedPhone =
      typeof createUserDto.phone === 'string' &&
      createUserDto.phone.trim().length > 0
        ? createUserDto.phone.trim()
        : null;

    const uniqueRoleIds = Array.from(new Set(createUserDto.roleIds || []));
    if (uniqueRoleIds.length === 0) {
      throw new BadRequestException('Debe especificar al menos un rol válido');
    }

    const normalizedModules: ModuleCode[] = [];
    if (
      createUserDto.modulePermissions &&
      createUserDto.modulePermissions.length > 0
    ) {
      const seenModules = new Set<ModuleCode>();
      for (const rawCode of createUserDto.modulePermissions) {
        const normalizedCode = normalizeModuleCode(rawCode);
        if (!normalizedCode) {
          throw new BadRequestException(`Código de módulo inválido: ${rawCode}`);
        }
        if (!seenModules.has(normalizedCode)) {
          seenModules.add(normalizedCode);
          normalizedModules.push(normalizedCode);
        }
      }
    }

    const { savedUser, temporaryPassword } = await this.dataSource.transaction(
      async (manager) => {
        const userRepo = manager.getRepository(User);
        const roleRepo = manager.getRepository(Role);
        const umpRepo = manager.getRepository(UserModulePermission);

        const existingEmail = await this.findExistingByEmail(
          userRepo,
          normalizedEmail,
        );
        if (existingEmail) {
          throw new ConflictException({
            code: 'EMAIL_ALREADY_EXISTS',
            message: existingEmail.deletedAt
              ? 'El correo electrónico pertenece a una cuenta dada de baja y no puede reutilizarse'
              : 'El correo electrónico ya está registrado',
          });
        }

        const existingUsername = await this.findExistingByUsername(
          userRepo,
          normalizedUsername,
        );
        if (existingUsername) {
          throw new ConflictException({
            code: 'USERNAME_ALREADY_EXISTS',
            message: existingUsername.deletedAt
              ? 'El nombre de usuario pertenece a una cuenta dada de baja y no puede reutilizarse'
              : 'El nombre de usuario ya está registrado',
          });
        }

        const roles = await roleRepo.findBy({
          id: In(uniqueRoleIds),
        });
        if (roles.length !== uniqueRoleIds.length) {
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

        const generatedPassword = generateSecureTemporaryPassword(16);
        const passwordHash = await bcrypt.hash(generatedPassword, 10);

        const user = userRepo.create({
          firstName: normalizedFirstName,
          lastName: normalizedLastName,
          email: normalizedEmail,
          username: normalizedUsername,
          phone: normalizedPhone,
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
          const sqlState = dbError?.code || dbError?.driverError?.code;
          if (sqlState === '23505') {
            this.mapUniqueConstraintError(dbError);
          }
          throw dbError;
        }

        const assignedModules: string[] = [];
        for (const moduleCode of normalizedModules) {
          const ump = umpRepo.create({
            userId: saved.id,
            moduleCode,
          });
          await umpRepo.save(ump);
          assignedModules.push(moduleCode);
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

        return { savedUser: saved, temporaryPassword: generatedPassword };
      },
    );

    const { passwordHash: _, ...userWithoutPassword } = savedUser;

    return {
      user: userWithoutPassword,
      temporaryPassword,
    };
  }

  private escapeLikePattern(value: string): string {
    return value.replace(/[\\%_]/g, '\\$&');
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
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 10));
    const skip = (safePage - 1) * safeLimit;
    const queryBuilder = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.roles', 'role')
      .leftJoinAndSelect('user.modulePermissions', 'modulePermission');

    if (filters) {
      const trimmedSearch =
        typeof filters.search === 'string' ? filters.search.trim() : '';
      if (trimmedSearch) {
        const escapedSearch = this.escapeLikePattern(trimmedSearch.toLowerCase());
        queryBuilder.andWhere(
          `(LOWER(user.firstName) LIKE :search ESCAPE '\\' OR LOWER(user.lastName) LIKE :search ESCAPE '\\' OR LOWER(user.username) LIKE :search ESCAPE '\\' OR LOWER(user.email) LIKE :search ESCAPE '\\' OR LOWER(CONCAT(user.firstName, ' ', user.lastName)) LIKE :search ESCAPE '\\')`,
          { search: `%${escapedSearch}%` },
        );
      }

      const trimmedEmail =
        typeof filters.email === 'string' ? filters.email.trim() : '';
      if (trimmedEmail) {
        const escapedEmail = this.escapeLikePattern(trimmedEmail.toLowerCase());
        queryBuilder.andWhere(`LOWER(user.email) LIKE :email ESCAPE '\\'`, {
          email: `%${escapedEmail}%`,
        });
      }

      if (filters.isActive !== undefined) {
        queryBuilder.andWhere('user.isActive = :isActive', {
          isActive: filters.isActive,
        });
      }

      if (filters.roleId) {
        queryBuilder.andWhere(
          `EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = user.id AND ur.role_id = :roleId)`,
          { roleId: filters.roleId },
        );
      }
    }

    queryBuilder.skip(skip).take(safeLimit).orderBy('user.createdAt', 'DESC');
    if (typeof queryBuilder.addOrderBy === 'function') {
      queryBuilder.addOrderBy('user.id', 'DESC');
    }

    const [users, total] = await queryBuilder.getManyAndCount();
    const totalPages = Math.ceil(total / safeLimit);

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
        page: safePage,
        limit: safeLimit,
        totalPages,
      },
    };
  }

  async findOne(id: string) {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['roles', 'roles.permissions', 'modulePermissions'],
    });

    if (!user || user.deletedAt) {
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

  async isLastActiveSuperadmin(
    userId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const repo = manager ? manager.getRepository(User) : this.userRepository;
    const user = await repo.findOne({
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

    const activeSuperadminsCount = await repo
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
      const isLastSuper = await this.isLastActiveSuperadmin(userId, manager);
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

      if (!user || user.deletedAt) {
        throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
      }

      if (updateUserDto.email !== undefined) {
        if (typeof updateUserDto.email !== 'string') {
          throw new BadRequestException('El correo electrónico es inválido');
        }
        const normalizedEmail = updateUserDto.email.trim().toLowerCase();
        if (!normalizedEmail) {
          throw new BadRequestException('El correo electrónico es obligatorio');
        }
        if (normalizedEmail !== (user.email || '').toLowerCase()) {
          const existingEmail = await this.findExistingByEmail(
            userRepo,
            normalizedEmail,
          );
          if (existingEmail && existingEmail.id !== id) {
            throw new ConflictException({
              code: 'EMAIL_ALREADY_EXISTS',
              message: existingEmail.deletedAt
                ? 'El correo electrónico pertenece a una cuenta dada de baja y no puede reutilizarse'
                : 'El correo electrónico ya está registrado',
            });
          }
          user.email = normalizedEmail;
        }
      }

      if (updateUserDto.username !== undefined) {
        if (typeof updateUserDto.username !== 'string') {
          throw new BadRequestException('El nombre de usuario es inválido');
        }
        const normalizedUsername = updateUserDto.username.trim().toLowerCase();
        if (
          !normalizedUsername ||
          normalizedUsername.length < 3 ||
          normalizedUsername.length > 50 ||
          !/^[a-z0-9._-]+$/.test(normalizedUsername)
        ) {
          throw new BadRequestException(
            'El nombre de usuario debe tener entre 3 y 50 caracteres válidos',
          );
        }
        if (normalizedUsername !== (user.username || '').toLowerCase()) {
          const existingUsername = await this.findExistingByUsername(
            userRepo,
            normalizedUsername,
          );
          if (existingUsername && existingUsername.id !== id) {
            throw new ConflictException({
              code: 'USERNAME_ALREADY_EXISTS',
              message: existingUsername.deletedAt
                ? 'El nombre de usuario pertenece a una cuenta dada de baja y no puede reutilizarse'
                : 'El nombre de usuario ya está registrado',
            });
          }
          user.username = normalizedUsername;
        }
      }

      if (updateUserDto.firstName !== undefined) {
        if (typeof updateUserDto.firstName !== 'string') {
          throw new BadRequestException('El nombre debe ser una cadena de texto');
        }
        const trimmedFirst = updateUserDto.firstName.trim();
        if (!trimmedFirst || trimmedFirst.length > 100) {
          throw new BadRequestException(
            'El nombre debe tener entre 1 y 100 caracteres',
          );
        }
        user.firstName = trimmedFirst;
      }

      if (updateUserDto.lastName !== undefined) {
        if (typeof updateUserDto.lastName !== 'string') {
          throw new BadRequestException(
            'El apellido debe ser una cadena de texto',
          );
        }
        const trimmedLast = updateUserDto.lastName.trim();
        if (!trimmedLast || trimmedLast.length > 100) {
          throw new BadRequestException(
            'El apellido debe tener entre 1 y 100 caracteres',
          );
        }
        user.lastName = trimmedLast;
      }

      if (updateUserDto.phone !== undefined) {
        if (updateUserDto.phone === null) {
          user.phone = null;
        } else if (typeof updateUserDto.phone === 'string') {
          const trimmedPhone = updateUserDto.phone.trim();
          user.phone = trimmedPhone.length > 0 ? trimmedPhone : null;
        } else {
          throw new BadRequestException(
            'El teléfono debe ser una cadena de texto o null',
          );
        }
      }

      if (
        updateUserDto.isActive !== undefined &&
        updateUserDto.isActive !== user.isActive
      ) {
        if (updateUserDto.isActive === false) {
          const isLastSuper = await this.isLastActiveSuperadmin(id, manager);
          if (isLastSuper) {
            throw new ConflictException(
              'Operación rechazada: No se puede desactivar al último administrador activo en el sistema.',
            );
          }
          user.tokenVersion = (user.tokenVersion || 0) + 1;
          await this.refreshTokenService.revokeAllUserTokens(id, manager);
        }
        user.isActive = updateUserDto.isActive;
      }

      let rolesChanged = false;
      let newRolesNames: string[] = user.roles?.map((r) => r.name) || [];
      if (updateUserDto.roleIds !== undefined) {
        const uniqueRoleIds = Array.from(new Set(updateUserDto.roleIds));
        if (uniqueRoleIds.length === 0) {
          throw new BadRequestException('Debe especificar al menos un rol válido');
        }
        const roles = await roleRepo.findBy({
          id: In(uniqueRoleIds),
        });
        if (roles.length !== uniqueRoleIds.length) {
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

        const isLastSuper = await this.isLastActiveSuperadmin(id, manager);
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
      try {
        await userRepo.save(user);
      } catch (dbError: any) {
        const sqlState = dbError?.code || dbError?.driverError?.code;
        if (sqlState === '23505') {
          this.mapUniqueConstraintError(dbError);
        }
        throw dbError;
      }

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
      if (!user || user.deletedAt) {
        throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
      }

      const isLastSuper = await this.isLastActiveSuperadmin(id, manager);
      if (isLastSuper) {
        throw new ConflictException(
          'Operación rechazada: No se puede eliminar o desactivar al último administrador activo en el sistema.',
        );
      }

      user.isActive = false;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await userRepo.save(user);
      const softRemoved = await userRepo.softRemove(user);
      await this.refreshTokenService.revokeAllUserTokens(id, manager);
      return softRemoved;
    });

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

  private async rotateTemporaryPasswordInternal(
    id: string,
    options: {
      clearLockout: boolean;
      rejectIfInactive: boolean;
      auditEvent: 'USER_TEMP_PASSWORD_GENERATED' | 'USER_UNLOCKED_AND_RESET';
      currentUser?: any;
    },
  ): Promise<{ user: Omit<User, 'passwordHash'>; temporaryPassword: string }> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const user = await queryRunner.manager.findOne(User, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
        withDeleted: false,
      });

      if (!user) {
        throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
      }

      if (options.rejectIfInactive && !user.isActive) {
        throw new ConflictException({
          code: 'USER_INACTIVE',
          message:
            'Operación rechazada: No se puede desbloquear o restablecer una cuenta inactiva.',
        });
      }

      const temporaryPassword = generateSecureTemporaryPassword(16);
      const passwordHash = await bcrypt.hash(temporaryPassword, 10);

      user.passwordHash = passwordHash;
      user.mustChangePassword = true;
      user.tokenVersion = (user.tokenVersion || 0) + 1;

      if (options.clearLockout) {
        user.failedLoginAttempts = 0;
        user.lockedUntil = null;
        user.isBlocked = false;
      }

      const savedUser = await queryRunner.manager.save(User, user);

      await queryRunner.manager.update(
        RefreshToken,
        { userId: savedUser.id, revoked: false },
        { revoked: true },
      );

      await queryRunner.manager.update(
        PasswordResetToken,
        { userId: savedUser.id, used: false },
        { used: true },
      );

      const userWithRelations = await queryRunner.manager.findOne(User, {
        where: { id: savedUser.id },
        relations: ['roles'],
        withDeleted: false,
      });
      if (userWithRelations?.roles) {
        savedUser.roles = userWithRelations.roles;
      }

      this.logger.log(
        JSON.stringify({
          event: options.auditEvent,
          actorId:
            options.currentUser?.id || options.currentUser?.userId || 'SYSTEM',
          targetUserId: savedUser.id,
          tokenVersion: savedUser.tokenVersion,
          timestamp: new Date().toISOString(),
        }),
      );

      await queryRunner.commitTransaction();

      const { passwordHash: _, ...userWithoutPassword } = savedUser;
      return {
        user: userWithoutPassword,
        temporaryPassword,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async generateTemporaryPassword(
    id: string,
    currentUser?: any,
  ): Promise<{ user: Omit<User, 'passwordHash'>; temporaryPassword: string }> {
    return this.rotateTemporaryPasswordInternal(id, {
      clearLockout: false,
      rejectIfInactive: false,
      auditEvent: 'USER_TEMP_PASSWORD_GENERATED',
      currentUser,
    });
  }

  async unlockUser(
    id: string,
    currentUser?: any,
  ): Promise<Omit<User, 'passwordHash'>> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const user = await queryRunner.manager.findOne(User, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
        withDeleted: false,
      });

      if (!user) {
        throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
      }

      if (!user.isActive) {
        throw new ConflictException({
          code: 'USER_INACTIVE',
          message:
            'Operación rechazada: No se puede desbloquear una cuenta inactiva.',
        });
      }

      user.failedLoginAttempts = 0;
      user.lockedUntil = null;
      user.isBlocked = false;

      const saved = await queryRunner.manager.save(User, user);

      const userWithRelations = await queryRunner.manager.findOne(User, {
        where: { id: saved.id },
        relations: ['roles'],
        withDeleted: false,
      });
      if (userWithRelations?.roles) {
        saved.roles = userWithRelations.roles;
      }

      this.logger.log(
        JSON.stringify({
          event: 'USER_UNLOCKED',
          actorId: currentUser?.id || currentUser?.userId || 'SYSTEM',
          targetUserId: id,
          timestamp: new Date().toISOString(),
        }),
      );

      await queryRunner.commitTransaction();

      const { passwordHash: _, ...safeUser } = saved;
      return safeUser;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async unlockAndResetPassword(
    id: string,
    currentUser?: any,
  ): Promise<{ user: Omit<User, 'passwordHash'>; temporaryPassword: string }> {
    return this.rotateTemporaryPasswordInternal(id, {
      clearLockout: true,
      rejectIfInactive: true,
      auditEvent: 'USER_UNLOCKED_AND_RESET',
      currentUser,
    });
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
