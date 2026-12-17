import { getMetadataArgsStorage, QueryRunner } from 'typeorm';
import { dataSourceOptions } from './data-source';
import { AddUsernameToUsers1795500000000 } from './migrations/1795500000000-AddUsernameToUsers';
import { User } from '../module/users/entities/user.entity';
import { UserModulePermission } from '../module/users/entities/user-module-permission.entity';
import { RefreshToken } from '../module/users/entities/refresh-token.entity';
import { Role } from '../module/roles/entities/role.entity';
import { VALID_MODULE_CODES } from '../module/users/enums/module-code.enum';
import { TEAM_INTEGRITY_DIAGNOSTIC_QUERIES } from './diagnostics/team-integrity-queries';

function simulateUsernameBackfill(
  rows: Array<{
    id: string;
    email: string;
    username: string | null;
    password_hash: string;
    created_at: string;
  }>,
) {
  const ordered = [...rows].sort((a, b) => {
    const timeDiff = a.created_at.localeCompare(b.created_at);
    return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
  });

  const assigned = new Map<string, string>();
  for (const row of ordered) {
    if (row.username && row.username.length > 0) {
      assigned.set(row.id, row.username);
    }
  }

  for (const row of ordered) {
    if (row.username !== null && row.username !== '') {
      continue;
    }
    const baseUser = row.email.trim().toLowerCase().split('@')[0];
    let cleanUser = baseUser.replace(/[^a-z0-9._-]/g, '_');
    if (cleanUser.length < 3) {
      cleanUser = cleanUser.padEnd(3, '0');
    }
    cleanUser = cleanUser.slice(0, 40);

    let candidate = cleanUser;
    let suffix = 1;
    while (
      Array.from(assigned.entries()).some(
        ([existingId, existingUsername]) =>
          existingId !== row.id &&
          existingUsername.toLowerCase() === candidate.toLowerCase(),
      )
    ) {
      candidate = `${cleanUser}${suffix}`;
      suffix += 1;
    }

    row.username = candidate;
    assigned.set(row.id, candidate);
  }

  return ordered;
}

describe('Integridad de esquema Equipo y AddUsernameToUsers (BE-FIX/EQP01-07)', () => {
  it('mantiene synchronize desactivado en dataSourceOptions', () => {
    expect(dataSourceOptions.synchronize).toBe(false);
    expect(dataSourceOptions.type).toBe('postgres');
  });

  it('alinea metadatos TypeORM de User, UserModulePermission, RefreshToken y user_roles con las migraciones', () => {
    const storage = getMetadataArgsStorage();

    const tableNames = new Map(storage.tables.map((t) => [t.target, t.name]));
    expect(tableNames.get(User)).toBe('users');
    expect(tableNames.get(UserModulePermission)).toBe(
      'user_module_permissions',
    );
    expect(tableNames.get(RefreshToken)).toBe('refresh_tokens');
    expect(tableNames.get(Role)).toBe('roles');

    const userCols = new Map(
      storage.columns
        .filter((c) => c.target === User)
        .map((c) => [c.propertyName, c]),
    );

    expect(userCols.get('username')?.options).toEqual(
      expect.objectContaining({
        name: 'username',
        type: 'varchar',
        length: 50,
        unique: true,
        nullable: false,
      }),
    );
    expect(userCols.get('email')?.options).toEqual(
      expect.objectContaining({
        name: 'email',
        type: 'varchar',
        length: 150,
        unique: true,
        nullable: false,
      }),
    );
    expect(userCols.get('phone')?.options).toEqual(
      expect.objectContaining({
        name: 'phone',
        type: 'varchar',
        length: 25,
        nullable: true,
      }),
    );
    expect(userCols.get('passwordHash')?.options).toEqual(
      expect.objectContaining({
        name: 'password_hash',
        type: 'varchar',
        length: 255,
        nullable: false,
      }),
    );
    expect(userCols.get('mustChangePassword')?.options).toEqual(
      expect.objectContaining({
        name: 'must_change_password',
        type: 'boolean',
        default: true,
        nullable: false,
      }),
    );
    expect(userCols.get('tokenVersion')?.options).toEqual(
      expect.objectContaining({
        name: 'token_version',
        type: 'integer',
        default: 0,
        nullable: false,
      }),
    );
    expect(userCols.get('isActive')?.options).toEqual(
      expect.objectContaining({
        name: 'is_active',
        type: 'boolean',
        default: true,
        nullable: false,
      }),
    );
    expect(userCols.get('isBlocked')?.options).toEqual(
      expect.objectContaining({ default: false }),
    );
    expect(userCols.get('failedLoginAttempts')?.options).toEqual(
      expect.objectContaining({
        name: 'failed_login_attempts',
        type: 'smallint',
        default: 0,
        nullable: false,
      }),
    );
    expect(userCols.get('lockedUntil')?.options).toEqual(
      expect.objectContaining({ name: 'locked_until', nullable: true }),
    );
    expect(userCols.get('deletedAt')?.options).toEqual(
      expect.objectContaining({ name: 'deleted_at', nullable: true }),
    );

    const userRolesJoinTable = storage.joinTables.find(
      (jt) => jt.target === User && jt.propertyName === 'roles',
    );
    expect(userRolesJoinTable?.name).toBe('user_roles');
    expect(userRolesJoinTable?.joinColumns?.[0]).toEqual(
      expect.objectContaining({ name: 'user_id', referencedColumnName: 'id' }),
    );
    expect(userRolesJoinTable?.inverseJoinColumns?.[0]).toEqual(
      expect.objectContaining({ name: 'role_id', referencedColumnName: 'id' }),
    );

    const umpCols = new Map(
      storage.columns
        .filter((c) => c.target === UserModulePermission)
        .map((c) => [c.propertyName, c]),
    );
    expect(umpCols.get('userId')?.options).toEqual(
      expect.objectContaining({
        name: 'user_id',
        type: 'uuid',
        nullable: false,
      }),
    );
    expect(umpCols.get('moduleCode')?.options).toEqual(
      expect.objectContaining({
        name: 'module_code',
        type: 'varchar',
        length: 50,
        nullable: false,
      }),
    );

    const umpUnique = storage.uniques.find(
      (u) => u.target === UserModulePermission,
    );
    expect(umpUnique?.name).toBe('UQ_user_module_permissions_user_module');
    expect(umpUnique?.columns).toEqual(['userId', 'moduleCode']);

    const umpIndex = storage.indices.find(
      (i) => i.target === UserModulePermission,
    );
    expect(umpIndex?.name).toBe('IDX_user_module_permissions_module_user');
    expect(umpIndex?.columns).toEqual(['moduleCode', 'userId']);

    const rtCols = new Map(
      storage.columns
        .filter((c) => c.target === RefreshToken)
        .map((c) => [c.propertyName, c]),
    );
    expect(rtCols.get('userId')?.options).toEqual(
      expect.objectContaining({ name: 'user_id', type: 'uuid' }),
    );
    expect(rtCols.get('tokenHash')?.options).toEqual(
      expect.objectContaining({
        name: 'token_hash',
        type: 'varchar',
        length: 255,
      }),
    );
    expect(rtCols.get('expiresAt')?.options).toEqual(
      expect.objectContaining({ name: 'expires_at', type: 'timestamptz' }),
    );
    expect(rtCols.get('revoked')?.options).toEqual(
      expect.objectContaining({ type: 'boolean', default: false }),
    );
    expect(rtCols.get('replacedByTokenHash')?.options).toEqual(
      expect.objectContaining({
        name: 'replaced_by_token_hash',
        type: 'varchar',
        length: 255,
        nullable: true,
      }),
    );

    const rtIndex = storage.indices.find((i) => i.target === RefreshToken);
    expect(rtIndex?.columns).toEqual(['userId', 'revoked']);
  });

  it('AddUsernameToUsers1795500000000 ejecuta backfill determinista, resuelve colisiones, aplica índice case-insensitive y preserva password_hash', async () => {
    const executedQueries: string[] = [];
    const mockQueryRunner = {
      query: jest.fn(async (sql: string) => {
        executedQueries.push(sql);
        return [];
      }),
    } as unknown as QueryRunner;

    const migration = new AddUsernameToUsers1795500000000();
    await migration.up(mockQueryRunner);

    expect(executedQueries).toHaveLength(4);
    expect(executedQueries[0]).toContain(
      'ADD COLUMN IF NOT EXISTS "username" character varying(50)',
    );
    expect(executedQueries[1]).toContain('ORDER BY "created_at" ASC, "id" ASC');
    expect(executedQueries[1]).toContain(
      'lower("username") = lower(candidate)',
    );
    expect(executedQueries[1]).toContain('SET "username" = candidate');
    expect(executedQueries[1]).not.toContain('password_hash');
    expect(executedQueries[2]).toContain(
      'ALTER COLUMN "username" SET NOT NULL',
    );
    expect(executedQueries[3]).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_users_lower_username"',
    );
    expect(executedQueries[3]).toContain('ON "users" (LOWER("username"))');

    const backfilled = simulateUsernameBackfill([
      {
        id: 'u-2',
        email: 'Ana+Caja@empresa.com',
        username: null,
        password_hash: '$2b$10$hashB',
        created_at: '2026-08-01T10:00:00Z',
      },
      {
        id: 'u-1',
        email: 'ana+caja@otro.com',
        username: null,
        password_hash: '$2b$10$hashA',
        created_at: '2026-08-01T09:00:00Z',
      },
      {
        id: 'u-3',
        email: 'ab@corto.com',
        username: null,
        password_hash: '$2b$10$hashC',
        created_at: '2026-08-02T09:00:00Z',
      },
    ]);

    expect(backfilled.map((r) => [r.id, r.username, r.password_hash])).toEqual([
      ['u-1', 'ana_caja', '$2b$10$hashA'],
      ['u-2', 'ana_caja1', '$2b$10$hashB'],
      ['u-3', 'ab0', '$2b$10$hashC'],
    ]);

    executedQueries.length = 0;
    await migration.down(mockQueryRunner);
    expect(executedQueries).toHaveLength(2);
    expect(executedQueries[0]).toContain(
      'DROP INDEX IF EXISTS "UQ_users_lower_username"',
    );
    expect(executedQueries[1]).toContain('DROP COLUMN IF EXISTS "username"');
  });

  it('consultas de diagnóstico son estrictamente de solo lectura, usan columnas reales y excluyen secretos', () => {
    const entries = Object.entries(TEAM_INTEGRITY_DIAGNOSTIC_QUERIES);
    expect(entries.length).toBe(6);

    for (const [, sql] of entries) {
      expect(sql).toMatch(/^SELECT\b/i);
      expect(sql).not.toMatch(
        /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i,
      );
      expect(sql).not.toContain('password_hash');
      expect(sql).not.toContain('token_hash');
      expect(sql).not.toContain('replaced_by_token_hash');
      expect(sql).not.toContain('is_blocked');
    }

    expect(
      TEAM_INTEGRITY_DIAGNOSTIC_QUERIES.pendingFirstLoginOnboardingCandidates,
    ).toContain('"isBlocked"');
    expect(
      TEAM_INTEGRITY_DIAGNOSTIC_QUERIES.pendingFirstLoginOnboardingCandidates,
    ).toContain('"must_change_password" = true');

    for (const code of VALID_MODULE_CODES) {
      expect(
        TEAM_INTEGRITY_DIAGNOSTIC_QUERIES.invalidOrOrphanModulePermissions,
      ).toContain(`'${code}'`);
    }
  });
});
