import {
  ModuleCode,
  VALID_MODULE_CODES,
  isValidModuleCode,
} from '../enums/module-code.enum';
import { UserModulePermission } from './user-module-permission.entity';
import { User } from './user.entity';

describe('UserModulePermission Entity y Catálogo Canónico (BE-EQP02-02)', () => {
  describe('Catálogo Canónico de Módulos (ModuleCode)', () => {
    it('debe contener exactamente los 11 módulos canónicos definidos en el contrato', () => {
      const expectedModules = [
        'dashboard',
        'suppliers',
        'purchases',
        'products',
        'inventory',
        'customers',
        'pos',
        'orders',
        'sales',
        'team',
        'cms',
      ];

      expect(VALID_MODULE_CODES).toHaveLength(11);
      expect(Object.values(ModuleCode)).toEqual(expectedModules);
      expect(VALID_MODULE_CODES).toEqual(
        expect.arrayContaining(expectedModules),
      );
    });

    it('debe validar positivamente cada código de módulo canónico', () => {
      for (const code of VALID_MODULE_CODES) {
        expect(isValidModuleCode(code)).toBe(true);
      }
    });

    it('debe rechazar códigos de módulo inválidos o inexistentes', () => {
      expect(isValidModuleCode('finance')).toBe(false);
      expect(isValidModuleCode('billing')).toBe(false);
      expect(isValidModuleCode('ADMIN')).toBe(false);
      expect(isValidModuleCode('')).toBe(false);
      expect(isValidModuleCode('DASHBOARD')).toBe(false);
    });
  });

  describe('Entidad UserModulePermission', () => {
    it('debe instanciar correctamente con sus campos requeridos', () => {
      const permission = new UserModulePermission();
      permission.id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
      permission.userId = 'u1b2c3d4-e5f6-7890-abcd-ef1234567890';
      permission.moduleCode = ModuleCode.DASHBOARD;
      permission.createdAt = new Date('2026-11-14T12:00:00Z');
      permission.updatedAt = new Date('2026-11-14T12:00:00Z');

      expect(permission.id).toBe('a1b2c3d4-e5f6-7890-abcd-ef1234567890');
      expect(permission.userId).toBe('u1b2c3d4-e5f6-7890-abcd-ef1234567890');
      expect(permission.moduleCode).toBe('dashboard');
      expect(permission.createdAt).toBeInstanceOf(Date);
      expect(permission.updatedAt).toBeInstanceOf(Date);
    });
  });

  describe('Entidad User (Integración con phone y modulePermissions)', () => {
    it('debe permitir phone como nulo o indefinido manteniendo compatibilidad', () => {
      const user = new User();
      user.id = 'usr-uuid-1';
      user.email = 'colaborador@tienda.local';
      user.phone = null;

      expect(user.phone).toBeNull();

      user.phone = '+503 7000-1234';
      expect(user.phone).toBe('+503 7000-1234');
    });

    it('debe preservar intactos los campos críticos de autenticación, bloqueo y token_version', () => {
      const user = new User();
      user.id = 'usr-uuid-2';
      user.isActive = true;
      user.isBlocked = false;
      user.failedLoginAttempts = 0;
      user.lockedUntil = null;
      user.tokenVersion = 5;
      user.roles = [];
      user.modulePermissions = [];

      expect(user.isActive).toBe(true);
      expect(user.isBlocked).toBe(false);
      expect(user.failedLoginAttempts).toBe(0);
      expect(user.lockedUntil).toBeNull();
      expect(user.tokenVersion).toBe(5);
      expect(user.roles).toEqual([]);
      expect(user.modulePermissions).toEqual([]);
    });
  });
});
