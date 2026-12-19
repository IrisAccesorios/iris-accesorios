import { PermissionsResolverService } from './permissions-resolver.service';
import { ModuleCode } from '../../users/enums/module-code.enum';
import {
  ALL_CANONICAL_PERMISSIONS,
  MODULE_DEFINITIONS,
  normalizeModuleCode,
} from '../constants/module-catalog.constant';

describe('PermissionsResolverService y Catálogo Canónico (BE-EQP02-03)', () => {
  let service: PermissionsResolverService;

  beforeEach(() => {
    service = new PermissionsResolverService();
  });

  describe('1. Herencia Deshabilitada en Roles Ordinarios', () => {
    it('otorga 0 permisos atómicos y marca isPrivileged=false para rol EMPLEADO con assignedModules=[]', () => {
      const result = service.resolveModulePermissions(
        [{ name: 'EMPLEADO' }],
        [],
      );

      expect(result.isPrivileged).toBe(false);
      expect(result.assignedModules).toEqual([]);
      expect(result.resolvedPermissions).toHaveLength(0);
      expect(result.resolvedPermissions).toEqual([]);
      expect(result.visualRoles).toEqual(['EMPLEADO']);
    });

    it('otorga 0 permisos atómicos y marca isPrivileged=false para rol VENDEDOR sin módulos asignados', () => {
      const result = service.resolveModulePermissions(['VENDEDOR'], null);

      expect(result.isPrivileged).toBe(false);
      expect(result.assignedModules).toEqual([]);
      expect(result.resolvedPermissions).toHaveLength(0);
      expect(result.visualRoles).toEqual(['VENDEDOR']);
    });
  });

  describe('2. Aislamiento Estricto por Checkbox', () => {
    it('aislamiento Proveedores: resuelve únicamente permisos de proveedores sin acceso lateral', () => {
      const result = service.resolveModulePermissions(
        ['EMPLEADO'],
        ['suppliers'],
      );

      expect(result.isPrivileged).toBe(false);
      expect(result.assignedModules).toEqual([ModuleCode.SUPPLIERS]);
      expect(result.resolvedPermissions).toEqual(
        expect.arrayContaining([
          'suppliers:read',
          'suppliers:create',
          'suppliers:update',
          'suppliers:delete',
        ]),
      );
      expect(result.resolvedPermissions).not.toContain('pos:checkout');
      expect(result.resolvedPermissions).not.toContain('inventory:adjust');
      expect(result.resolvedPermissions).not.toContain('dashboard:read');
    });

    it('aislamiento Dashboard: resuelve exclusivamente dashboard:read con cero acceso a otros módulos', () => {
      const result = service.resolveModulePermissions(
        ['EMPLEADO'],
        ['dashboard'],
      );

      expect(result.assignedModules).toEqual([ModuleCode.DASHBOARD]);
      expect(result.resolvedPermissions).toEqual(['dashboard:read']);
    });

    it('aislamiento Equipo: resuelve únicamente visualización y nunca mutación de privilegios ni desbloqueo', () => {
      // Condición de seguridad crítica: equipo nunca otorga users:create, users:assign-roles ni unlock
      const result = service.resolveModulePermissions(['EMPLEADO'], ['team']);

      expect(result.assignedModules).toEqual([ModuleCode.TEAM]);
      expect(result.resolvedPermissions).toEqual(['users:read', 'roles:read']);
      expect(result.resolvedPermissions).not.toContain('users:create');
      expect(result.resolvedPermissions).not.toContain('users:update');
      expect(result.resolvedPermissions).not.toContain('users:delete');
      expect(result.resolvedPermissions).not.toContain('users:assign-roles');
      expect(result.resolvedPermissions).not.toContain('roles:create');
      expect(result.resolvedPermissions).not.toContain('roles:update');
      expect(result.resolvedPermissions).not.toContain('roles:delete');
    });
  });

  describe('3. Normalización y Deduplicación', () => {
    it('normaliza alias en español, inglés y variantes sin generar duplicados', () => {
      expect(normalizeModuleCode('proveedores')).toBe(ModuleCode.SUPPLIERS);
      expect(normalizeModuleCode('providers')).toBe(ModuleCode.SUPPLIERS);
      expect(normalizeModuleCode('SUPPLIERS')).toBe(ModuleCode.SUPPLIERS);
      expect(normalizeModuleCode('punto de venta')).toBe(ModuleCode.POS);
      expect(normalizeModuleCode('gestion de contenido')).toBe(ModuleCode.CMS);

      const result = service.resolveModulePermissions(
        ['EMPLEADO'],
        ['suppliers', 'proveedores', 'providers', 'dashboard'],
      );

      expect(result.assignedModules).toHaveLength(2);
      expect(result.assignedModules).toEqual(
        expect.arrayContaining([ModuleCode.SUPPLIERS, ModuleCode.DASHBOARD]),
      );

      const uniquePermissions = new Set(result.resolvedPermissions);
      expect(result.resolvedPermissions.length).toBe(uniquePermissions.size);
    });

    it('ignora códigos inválidos sin lanzar excepciones ni conceder accesos no autorizados', () => {
      expect(normalizeModuleCode('hack_module')).toBeNull();
      expect(normalizeModuleCode('')).toBeNull();

      const result = service.resolveModulePermissions(
        ['EMPLEADO'],
        ['unknown_code', 'invalid_module', ''],
      );

      expect(result.isPrivileged).toBe(false);
      expect(result.assignedModules).toEqual([]);
      expect(result.resolvedPermissions).toEqual([]);
    });
  });

  describe('4. Bypass Centralizado para Administrador Global', () => {
    it('identifica como privilegiado a usuario con rol ADMIN (case-insensitive) y otorga acceso total', () => {
      const result = service.resolveModulePermissions([{ name: 'admin' }], []);

      expect(result.isPrivileged).toBe(true);
      expect(result.resolvedPermissions).toEqual(
        expect.arrayContaining([...ALL_CANONICAL_PERMISSIONS]),
      );
      expect(result.resolvedPermissions.length).toBe(
        ALL_CANONICAL_PERMISSIONS.length,
      );
      expect(result.visualRoles).toEqual(['admin']);
    });

    it('identifica como privilegiado a SUPERADMIN incluso sin módulos asignados', () => {
      const result = service.resolveModulePermissions(['superadmin'], null);

      expect(result.isPrivileged).toBe(true);
      expect(result.resolvedPermissions.length).toBeGreaterThan(0);
      expect(result.assignedModules).toHaveLength(MODULE_DEFINITIONS.length);
    });
  });

  describe('5. Seguridad del Contrato /me', () => {
    it('formatea el perfil omitiendo passwordHash y secretos de seguridad', () => {
      const dirtyUser = {
        id: 'usr-uuid-100',
        email: 'empleado@tienda.local',
        firstName: 'Carlos',
        lastName: 'Gómez',
        phone: '+503 7123-4567',
        isActive: true,
        passwordHash: '$2b$10$supersecretcryptohash',
        tokenVersion: 4,
        failedLoginAttempts: 2,
        lockedUntil: null,
      };

      const profile = service.formatUserPermissionsProfile(
        dirtyUser,
        [{ name: 'EMPLEADO' }],
        ['dashboard'],
      );

      expect(profile).toHaveProperty('assignedModules', [ModuleCode.DASHBOARD]);
      expect(profile).toHaveProperty('resolvedPermissions', ['dashboard:read']);
      expect(profile).toHaveProperty('visualRoles', ['EMPLEADO']);
      expect(profile).toHaveProperty('isPrivileged', false);
      expect(profile.user).toEqual({
        id: 'usr-uuid-100',
        email: 'empleado@tienda.local',
        firstName: 'Carlos',
        lastName: 'Gómez',
        phone: '+503 7123-4567',
        isActive: true,
      });

      const serialized = JSON.stringify(profile);
      expect(serialized).not.toContain('passwordHash');
      expect(serialized).not.toContain('supersecretcryptohash');
      expect(serialized).not.toContain('tokenVersion');
      expect(serialized).not.toContain('failedLoginAttempts');
    });
  });
});
