import { DataSource } from 'typeorm';
import { seedUsers, getSeedUsers } from './03-users.seed';
import { User } from '../users/entities/user.entity';
import { Role } from '../roles/entities/role.entity';

describe('seedUsers idempotencia y cumplimiento de esquema (BE-FIX/EQP01-07)', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  function createInMemorySeedDataSource(initialUsers: any[] = []) {
    const usersStore = initialUsers.map((u) => ({ ...u }));
    const rolesStore = [
      { id: 'role-admin-uuid', name: 'ADMIN' },
      { id: 'role-empleado-uuid', name: 'EMPLEADO' },
    ];

    const qbMock: any = {
      params: {} as Record<string, string>,
      withDeleted: jest.fn().mockReturnThis(),
      where: jest.fn((_cond: string, params: Record<string, string>) => {
        qbMock.params = params;
        return qbMock;
      }),
      getOne: jest.fn(async () => {
        return (
          usersStore.find(
            (u) =>
              (u.email || '').toLowerCase() === qbMock.params.email ||
              (u.username || '').toLowerCase() === qbMock.params.username,
          ) || null
        );
      }),
    };

    const userRepo = {
      createQueryBuilder: jest.fn(() => qbMock),
      findOne: jest.fn(),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn(async (entity) => {
        const saved = { id: `user-${usersStore.length + 1}`, ...entity };
        usersStore.push(saved);
        return saved;
      }),
    };

    const roleRepo = {
      findOne: jest.fn(
        async ({ where }: any) =>
          rolesStore.find((r) => r.name === where.name) || null,
      ),
    };

    const dataSource = {
      getRepository: jest.fn((entity) => {
        if (entity === User) return userRepo;
        if (entity === Role) return roleRepo;
        return null;
      }),
    } as unknown as DataSource;

    return { dataSource, usersStore, userRepo, roleRepo };
  }

  it('crea usuarios iniciales con username válido y campos obligatorios, y es idempotente al reejecutarse', async () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation();
    const { dataSource, usersStore, userRepo } = createInMemorySeedDataSource();

    await seedUsers(dataSource);
    expect(usersStore).toHaveLength(2);
    expect(userRepo.save).toHaveBeenCalledTimes(2);

    for (const user of usersStore) {
      expect(user.username).toMatch(/^[a-z0-9._-]{3,50}$/);
      expect(user.email).toBe(user.email.toLowerCase());
      expect(user.isActive).toBe(true);
      expect(user.mustChangePassword).toBe(false);
      expect(user.passwordHash).toBeDefined();
      expect(user.roles).toHaveLength(1);
    }

    const snapshotHashes = usersStore.map((u) => u.passwordHash);

    await seedUsers(dataSource);
    expect(usersStore).toHaveLength(2);
    expect(userRepo.save).toHaveBeenCalledTimes(2);
    expect(usersStore.map((u) => u.passwordHash)).toEqual(snapshotHashes);
    expect(logSpy).toHaveBeenCalled();
  });

  it('no sobrescribe ni duplica cuentas existentes detectadas por email/username case-insensitive o soft-deleted', async () => {
    jest.spyOn(console, 'log').mockImplementation();
    const existingAdmin = {
      id: 'existing-admin',
      firstName: 'Custom',
      lastName: 'Admin',
      username: 'ADMIN.ERP',
      email: 'ADMIN@ERP.LOCAL',
      passwordHash: '$2b$12$existingHashShouldNeverBeOverwritten',
      isActive: true,
      deletedAt: null,
    };
    const softDeletedEmployee = {
      id: 'deleted-emp',
      firstName: 'Old',
      lastName: 'Emp',
      username: 'empleado.erp',
      email: 'otro@erp.local',
      passwordHash: '$2b$12$deletedHashPreserved',
      isActive: false,
      deletedAt: new Date(),
    };

    const { dataSource, usersStore, userRepo } = createInMemorySeedDataSource([
      existingAdmin,
      softDeletedEmployee,
    ]);

    await seedUsers(dataSource);

    expect(usersStore).toHaveLength(2);
    expect(userRepo.save).not.toHaveBeenCalled();
    expect(usersStore[0].passwordHash).toBe(
      '$2b$12$existingHashShouldNeverBeOverwritten',
    );
    expect(usersStore[1].deletedAt).toBeInstanceOf(Date);
  });

  it('rechaza username inválido por variable de entorno y falla explícitamente si falta un rol', async () => {
    process.env.SEED_ADMIN_USERNAME = 'invalid admin!';
    const { dataSource } = createInMemorySeedDataSource();
    await expect(seedUsers(dataSource)).rejects.toThrow('Username inválido');

    delete process.env.SEED_ADMIN_USERNAME;
    const defaults = getSeedUsers();
    expect(defaults.map((u) => u.username)).toEqual([
      'admin.erp',
      'empleado.erp',
    ]);

    const emptyRolesDs = {
      getRepository: jest.fn((entity) => {
        if (entity === User) {
          return {
            createQueryBuilder: jest.fn(() => ({
              withDeleted: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            })),
          };
        }
        if (entity === Role) {
          return { findOne: jest.fn().mockResolvedValue(null) };
        }
        return null;
      }),
    } as unknown as DataSource;

    await expect(seedUsers(emptyRolesDs)).rejects.toThrow('no encontrado');
  });
});
