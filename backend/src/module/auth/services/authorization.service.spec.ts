import { AuthorizationService } from './authorization.service';
import { ALL_CANONICAL_PERMISSIONS } from '../../permissions/constants/module-catalog.constant';
import { ModuleCode } from '../../users/enums/module-code.enum';

describe('AuthorizationService (BE-EQP02-06)', () => {
  let service: AuthorizationService;

  beforeEach(() => {
    service = new AuthorizationService();
  });

  describe('isPrivilegedAdmin', () => {
    it('reconoce ADMIN y SUPERADMIN en cualquier formato de objeto o string', () => {
      expect(service.isPrivilegedAdmin(['ADMIN'])).toBe(true);
      expect(service.isPrivilegedAdmin(['superadmin'])).toBe(true);
      expect(service.isPrivilegedAdmin([{ name: 'ADMIN' }])).toBe(true);
      expect(service.isPrivilegedAdmin([{ name: 'SUPERADMIN' }])).toBe(true);
    });

    it('retorna false para roles ordinarios (EMPLEADO, VENDEDOR) o nulos', () => {
      expect(service.isPrivilegedAdmin(['EMPLEADO'])).toBe(false);
      expect(service.isPrivilegedAdmin(['VENDEDOR'])).toBe(false);
      expect(service.isPrivilegedAdmin([{ name: 'EMPLEADO' }])).toBe(false);
      expect(service.isPrivilegedAdmin(null)).toBe(false);
      expect(service.isPrivilegedAdmin([])).toBe(false);
    });
  });

  describe('resolvePermissions y Cero Herencia', () => {
    it('concede acceso total canónico a cuentas con rol ADMIN o SUPERADMIN', () => {
      const perms = service.resolvePermissions(['ADMIN'], []);
      expect(perms.size).toBe(ALL_CANONICAL_PERMISSIONS.length);
      expect(perms.has('dashboard:read')).toBe(true);
      expect(perms.has('users:read')).toBe(true);
    });

    it('asigna cero permisos a roles ordinarios sin registros en user_module_permissions', () => {
      const permsEmpleado = service.resolvePermissions(['EMPLEADO'], []);
      expect(permsEmpleado.size).toBe(0);

      const permsVendedor = service.resolvePermissions(['VENDEDOR'], []);
      expect(permsVendedor.size).toBe(0);
    });

    it('resuelve estrictamente los permisos atómicos de los módulos asignados', () => {
      const perms = service.resolvePermissions(
        ['EMPLEADO'],
        ['dashboard', 'suppliers'],
      );

      expect(perms.has('dashboard:read')).toBe(true);
      expect(perms.has('suppliers:read')).toBe(true);
      expect(perms.has('suppliers:create')).toBe(true);
      expect(perms.has('providers:read')).toBe(true);

      expect(perms.has('pos:read')).toBe(false);
      expect(perms.has('inventory:adjust')).toBe(false);
      expect(perms.has('orders:update')).toBe(false);
    });

    it('mantiene y recupera permisos de cache por version de sesion', () => {
      const set1 = service.resolvePermissions(
        ['EMPLEADO'],
        ['dashboard'],
        'user-uuid-1',
        1,
      );
      const set2 = service.resolvePermissions(
        ['EMPLEADO'],
        ['dashboard'],
        'user-uuid-1',
        1,
      );
      expect(set1).toBe(set2);

      const set3 = service.resolvePermissions(
        ['EMPLEADO'],
        ['orders'],
        'user-uuid-1',
        2,
      );
      expect(set3).not.toBe(set1);
      expect(set3.has('orders:read')).toBe(true);
      expect(set3.has('dashboard:read')).toBe(false);
    });
  });

  describe('hasAllPermissions y hasAllModules', () => {
    it('exige coincidencia exacta canonica de permisos y rechaza coincidencias parciales', () => {
      const user = {
        userId: 'u1',
        roles: ['EMPLEADO'],
        modulePermissions: ['dashboard'],
        tokenVersion: 1,
      };

      expect(service.hasAllPermissions(user, ['dashboard:read'])).toBe(true);
      // Prohibicion de startsWith o parciales
      expect(service.hasAllPermissions(user, ['dashboard'])).toBe(false);
      expect(service.hasAllPermissions(user, ['dashboard:'])).toBe(false);
      expect(service.hasAllPermissions(user, ['dashboard_read'])).toBe(false);
    });

    it('valida el acceso a modulos canónicos', () => {
      const user = {
        userId: 'u1',
        roles: ['EMPLEADO'],
        modulePermissions: ['pos', 'sales'],
      };

      expect(service.hasAllModules(user, [ModuleCode.POS])).toBe(true);
      expect(service.hasAllModules(user, ['sales'])).toBe(true);
      expect(service.hasAllModules(user, ['dashboard'])).toBe(false);
    });
  });

  describe('BE-FIX/EQP01-06: Jerarquía ADMIN vs SUPERADMIN y TEAM solo lectura', () => {
    it('el módulo team otorga únicamente users:read y roles:read sin permisos de escritura', () => {
      const perms = service.resolvePermissions(['EMPLEADO'], [ModuleCode.TEAM]);
      expect(perms.has('users:read')).toBe(true);
      expect(perms.has('roles:read')).toBe(true);
      expect(perms.has('users:create')).toBe(false);
      expect(perms.has('users:update')).toBe(false);
      expect(perms.has('users:delete')).toBe(false);
      expect(perms.has('roles:create')).toBe(false);
      expect(perms.has('roles:update')).toBe(false);
      expect(perms.has('roles:delete')).toBe(false);
    });

    it('aplica jerarquía estricta SUPERADMIN > ADMIN > ordinario y rechaza usuarios inactivos', () => {
      const superadminActor = { roles: ['SUPERADMIN'], isActive: true };
      const adminActor = { roles: ['ADMIN'], isActive: true };
      const employeeWithTeam = {
        roles: ['EMPLEADO'],
        modulePermissions: ['team'],
        isActive: true,
      };
      const inactiveAdmin = { roles: ['ADMIN'], isActive: false };

      expect(service.canManageTeam(superadminActor)).toBe(true);
      expect(service.canManageTeam(adminActor)).toBe(true);
      expect(service.canManageTeam(employeeWithTeam)).toBe(false);
      expect(service.canManageTeam(inactiveAdmin)).toBe(false);

      expect(service.canMutateTarget(superadminActor, ['SUPERADMIN'])).toBe(
        true,
      );
      expect(service.canMutateTarget(superadminActor, ['ADMIN'])).toBe(true);
      expect(service.canMutateTarget(superadminActor, ['EMPLEADO'])).toBe(true);

      expect(service.canMutateTarget(adminActor, ['SUPERADMIN'])).toBe(false);
      expect(service.canMutateTarget(adminActor, ['ADMIN'])).toBe(true);
      expect(service.canMutateTarget(adminActor, ['EMPLEADO'])).toBe(true);

      expect(service.canAssignRoles(adminActor, ['SUPERADMIN'])).toBe(false);
      expect(service.canAssignRoles(adminActor, ['ADMIN'])).toBe(true);
      expect(service.canAssignRoles(superadminActor, ['SUPERADMIN'])).toBe(
        true,
      );
      expect(service.canAssignRoles(employeeWithTeam, ['EMPLEADO'])).toBe(
        false,
      );

      expect(
        service.hasAllPermissions(
          {
            userId: 'u-inactive',
            roles: ['EMPLEADO'],
            modulePermissions: ['team'],
            isActive: false,
          },
          ['roles:read'],
        ),
      ).toBe(false);
    });
  });

  describe('FE-03: Módulo Compras permite lectura de proveedores sin escritura', () => {
    it('otorga suppliers:read y providers:read a purchases, manteniendo bloqueados suppliers:create/update/delete', () => {
      const purchasesUser = {
        userId: 'u-purchases',
        roles: ['EMPLEADO'],
        modulePermissions: [ModuleCode.PURCHASES],
        isActive: true,
        tokenVersion: 1,
      };
      const perms = service.getEffectivePermissions(purchasesUser);

      expect(perms.has('purchases:read')).toBe(true);
      expect(perms.has('suppliers:read')).toBe(true);
      expect(perms.has('providers:read')).toBe(true);
      expect(perms.has('suppliers:create')).toBe(false);
      expect(perms.has('suppliers:update')).toBe(false);
      expect(perms.has('suppliers:delete')).toBe(false);

      expect(
        service.hasAnyPermission(purchasesUser, [
          'suppliers:read',
          'purchases:read',
        ]),
      ).toBe(true);
      expect(
        service.hasAllPermissions(purchasesUser, ['suppliers:create']),
      ).toBe(false);
      expect(
        service.hasAnyPermission(
          {
            userId: 'u-other',
            roles: ['EMPLEADO'],
            modulePermissions: ['pos'],
            isActive: true,
          },
          ['suppliers:read', 'providers:read', 'purchases:read'],
        ),
      ).toBe(false);
    });
  });
});
