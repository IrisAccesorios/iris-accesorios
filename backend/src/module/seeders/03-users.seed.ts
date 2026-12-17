import { DataSource, Raw, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from '../users/entities/user.entity';
import { Role } from '../roles/entities/role.entity';

const USERNAME_PATTERN = /^[a-z0-9._-]{3,50}$/;

export interface SeedUser {
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  passwordEnv: string;
  defaultPwd: string;
  roleName: string;
}

export function getSeedUsers(env: NodeJS.ProcessEnv = process.env): SeedUser[] {
  return [
    {
      firstName: 'Admin',
      lastName: 'ERP',
      username: (env.SEED_ADMIN_USERNAME ?? 'admin.erp').trim().toLowerCase(),
      email: (env.SEED_ADMIN_EMAIL ?? 'admin@erp.local').trim().toLowerCase(),
      passwordEnv: env.SEED_ADMIN_PASSWORD ?? 'Admin1234!',
      defaultPwd: 'Admin1234!',
      roleName: 'ADMIN',
    },
    {
      firstName: 'Empleado',
      lastName: 'ERP',
      username: (env.SEED_EMPLEADO_USERNAME ?? 'empleado.erp')
        .trim()
        .toLowerCase(),
      email: (env.SEED_EMPLEADO_EMAIL ?? 'empleado@erp.local')
        .trim()
        .toLowerCase(),
      passwordEnv: env.SEED_EMPLEADO_PASSWORD ?? 'Empleado1234!',
      defaultPwd: 'Empleado1234!',
      roleName: 'EMPLEADO',
    },
  ];
}

async function findExistingSeedUser(
  userRepo: Repository<User>,
  normalizedEmail: string,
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
        .where(
          'LOWER(user.email) = :email OR LOWER(user.username) = :username',
          { email: normalizedEmail, username: normalizedUsername },
        )
        .getOne();
    }
  }

  return userRepo.findOne({
    where: [
      {
        email: Raw((alias) => `LOWER(${alias}) = :email`, {
          email: normalizedEmail,
        }),
      },
      {
        username: Raw((alias) => `LOWER(${alias}) = :username`, {
          username: normalizedUsername,
        }),
      },
    ],
    withDeleted: true,
  });
}

export async function seedUsers(dataSource: DataSource): Promise<void> {
  const userRepo = dataSource.getRepository(User);
  const roleRepo = dataSource.getRepository(Role);
  const seedList = getSeedUsers();

  for (const seed of seedList) {
    if (!USERNAME_PATTERN.test(seed.username)) {
      throw new Error(
        `Username inválido en seed para ${seed.email}: "${seed.username}"`,
      );
    }

    const existing = await findExistingSeedUser(
      userRepo,
      seed.email,
      seed.username,
    );
    if (existing) {
      console.log(
        `Usuario seed ${seed.email} (${seed.username}) ya existe; omitiendo sin sobrescribir.`,
      );
      continue;
    }

    const role = await roleRepo.findOne({ where: { name: seed.roleName } });
    if (!role) {
      throw new Error(
        `Rol ${seed.roleName} no encontrado. Ejecuta el seed de roles primero.`,
      );
    }

    const passwordHash = await bcrypt.hash(seed.passwordEnv, 12);

    await userRepo.save(
      userRepo.create({
        firstName: seed.firstName,
        lastName: seed.lastName,
        username: seed.username,
        email: seed.email,
        passwordHash,
        mustChangePassword: false,
        isActive: true,
        isBlocked: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 0,
        roles: [role],
      }),
    );

    console.log(
      `Usuario ${seed.email} (${seed.username}) creado con rol ${seed.roleName}.`,
    );
  }
}
