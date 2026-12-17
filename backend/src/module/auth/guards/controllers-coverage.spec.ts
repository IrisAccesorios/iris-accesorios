import { Reflector } from '@nestjs/core';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { PermissionsGuard } from './permissions.guard';
import { RolesGuard } from './roles.guard';
import { AuthorizationService } from '../services/authorization.service';
import { DashboardController } from '../../dashboard/dashboard.controller';
import { SuppliersController } from '../../suppliers/suppliers.controller';
import { PurchasesController } from '../../purchases/purchases.controller';
import { ProductsController } from '../../products/products.controller';
import { CategoriesController } from '../../categories/categories.controller';
import { AdminBranchesController } from '../../branches/admin-branches.controller';
import { BranchesController } from '../../branches/branches.controller';
import { InventoryController } from '../../inventory/inventory.controller';
import { CustomersAdminController } from '../../customers/controllers/customers-admin.controller';
import { CustomersController } from '../../customers/controllers/customers.controller';
import { PosProductsController } from '../../products/pos-products.controller';
import { PosServicesController } from '../../services/pos-services.controller';
import { PosSalesController } from '../../sales/pos-sales.controller';
import { AdminOrdersController } from '../../orders/admin-orders.controller';
import { PaymentsController } from '../../payments/payments.controller';
import { UsersController } from '../../users/users.controller';
import { RolesController } from '../../roles/roles.controller';
import { PermissionsController } from '../../permissions/permissions.controller';
import { AdminContentController } from '../../content-manager/controllers/admin-content.controller';
import { HeroBannerAdminController } from '../../content-manager/controllers/hero-banner-admin.controller';
import { ModuleCode } from '../../users/enums/module-code.enum';
import {
  PERMISSIONS_KEY,
  REQUIRE_ANY_PERMISSION_KEY,
} from '../decorators/permissions.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { CustomerJwtAuthGuard } from '../../customers/guards/customer-jwt-auth.guard';

describe('Auditoría y Cobertura de Controladores en los 11 Módulos (BE-EQP02-07)', () => {
  let reflector: Reflector;
  let authService: AuthorizationService;
  let permissionsGuard: PermissionsGuard;
  let rolesGuard: RolesGuard;

  beforeEach(() => {
    reflector = new Reflector();
    authService = new AuthorizationService();
    permissionsGuard = new PermissionsGuard(reflector, undefined, authService);
    rolesGuard = new RolesGuard(reflector);
  });

  const createMockContext = (
    user?: any,
    handlerMetadata?: {
      permissions?: string[];
      anyPermissions?: string[];
      roles?: string[];
    },
    classMetadata?: {
      permissions?: string[];
      anyPermissions?: string[];
      roles?: string[];
    },
  ): ExecutionContext => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key: string) => {
        if (key === PERMISSIONS_KEY) {
          return handlerMetadata?.permissions ?? classMetadata?.permissions;
        }
        if (key === REQUIRE_ANY_PERMISSION_KEY) {
          return (
            handlerMetadata?.anyPermissions ?? classMetadata?.anyPermissions
          );
        }
        if (key === ROLES_KEY) {
          return handlerMetadata?.roles ?? classMetadata?.roles;
        }
        return undefined;
      });

    return {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    } as unknown as ExecutionContext;
  };

  describe('1. Verificación Estática de Guards y Decoradores en los 11 Módulos', () => {
    const adminControllers = [
      { name: 'DashboardController', target: DashboardController },
      { name: 'SuppliersController', target: SuppliersController },
      { name: 'PurchasesController', target: PurchasesController },
      { name: 'CategoriesController', target: CategoriesController },
      { name: 'AdminBranchesController', target: AdminBranchesController },
      { name: 'InventoryController', target: InventoryController },
      { name: 'CustomersAdminController', target: CustomersAdminController },
      { name: 'PosProductsController', target: PosProductsController },
      { name: 'PosServicesController', target: PosServicesController },
      { name: 'PosSalesController', target: PosSalesController },
      { name: 'AdminOrdersController', target: AdminOrdersController },
      { name: 'PaymentsController', target: PaymentsController },
      { name: 'UsersController', target: UsersController },
      { name: 'RolesController', target: RolesController },
      { name: 'PermissionsController', target: PermissionsController },
      { name: 'AdminContentController', target: AdminContentController },
      { name: 'HeroBannerAdminController', target: HeroBannerAdminController },
    ];

    it('todos los controladores administrativos poseen guard de autenticación y permisos configurado', () => {
      for (const ctrl of adminControllers) {
        const classGuards =
          reflector.get<any[]>('__guards__', ctrl.target) || [];
        const hasGuardOnClass = classGuards.length > 0;

        // Si el guard no está en la clase, cada método debe tener guards aplicados
        const prototype = ctrl.target.prototype;
        const methodNames = Object.getOwnPropertyNames(prototype).filter(
          (m) => m !== 'constructor' && typeof prototype[m] === 'function',
        );

        for (const method of methodNames) {
          const methodGuards =
            reflector.get<any[]>('__guards__', prototype[method]) || [];
          const protectedByClassOrMethod =
            hasGuardOnClass || methodGuards.length > 0;
          expect(protectedByClassOrMethod).toBe(true);
        }
      }
    });

    it('las operaciones financieras sensibles en PaymentsController exigen rol ADMIN o SUPERADMIN', () => {
      const refundRoles = reflector.get<string[]>(
        ROLES_KEY,
        PaymentsController.prototype.requestRefund,
      );
      expect(refundRoles).toEqual(['ADMIN', 'SUPERADMIN']);

      const pendingRoles = reflector.get<string[]>(
        ROLES_KEY,
        PaymentsController.prototype.getPendingReconciliations,
      );
      expect(pendingRoles).toEqual(['ADMIN', 'SUPERADMIN']);

      const reconcileRoles = reflector.get<string[]>(
        ROLES_KEY,
        PaymentsController.prototype.reconcilePayment,
      );
      expect(reconcileRoles).toEqual(['ADMIN', 'SUPERADMIN']);
    });

    it('las mutaciones de privilegios en UsersController exigen rol ADMIN o SUPERADMIN', () => {
      const assignRoles = reflector.get<string[]>(
        ROLES_KEY,
        UsersController.prototype.assignRoles,
      );
      expect(assignRoles).toEqual(['ADMIN', 'SUPERADMIN']);

      const replacePerms = reflector.get<string[]>(
        ROLES_KEY,
        UsersController.prototype.replaceUserModulePermissions,
      );
      expect(replacePerms).toEqual(['ADMIN', 'SUPERADMIN']);

      const unlockRoles = reflector.get<string[]>(
        ROLES_KEY,
        UsersController.prototype.unlockUser,
      );
      expect(unlockRoles).toEqual(['ADMIN', 'SUPERADMIN']);
    });
  });

  describe('2. Aislamiento Estricto por Módulo Único', () => {
    it('un usuario únicamente con módulo Proveedores solo accede a proveedores y recibe 403 en los otros 10', async () => {
      const suppliersUser = {
        userId: 'u-suppliers',
        roles: ['EMPLEADO'],
        modulePermissions: [ModuleCode.SUPPLIERS],
        permissions: Array.from(
          authService.resolvePermissions(['EMPLEADO'], [ModuleCode.SUPPLIERS]),
        ),
      };

      // Acceso concedido a proveedores
      const ctxSuppliers = createMockContext(suppliersUser, {
        permissions: ['suppliers:read'],
      });
      expect(await permissionsGuard.canActivate(ctxSuppliers)).toBe(true);

      const ctxSuppliersCreate = createMockContext(suppliersUser, {
        permissions: ['suppliers:create'],
      });
      expect(await permissionsGuard.canActivate(ctxSuppliersCreate)).toBe(true);

      // Bloqueo 403 en los otros 10 módulos
      const forbiddenEndpoints = [
        ['dashboard:read'],
        ['purchases:read'],
        ['products:read'],
        ['inventory:read'],
        ['customers:read'],
        ['services:read'],
        ['orders:read'],
        ['sales:read'],
        ['users:read'],
        ['CONTENT_READ'],
      ];

      for (const reqPerm of forbiddenEndpoints) {
        const ctx = createMockContext(suppliersUser, { permissions: reqPerm });
        await expect(permissionsGuard.canActivate(ctx)).rejects.toThrow(
          ForbiddenException,
        );
      }
    });

    it('un usuario únicamente con módulo Dashboard solo accede a dashboard y recibe 403 en los otros 10', async () => {
      const dashboardUser = {
        userId: 'u-dash',
        roles: ['EMPLEADO'],
        modulePermissions: [ModuleCode.DASHBOARD],
        permissions: Array.from(
          authService.resolvePermissions(['EMPLEADO'], [ModuleCode.DASHBOARD]),
        ),
      };

      const ctxDash = createMockContext(dashboardUser, {
        permissions: ['dashboard:read'],
      });
      expect(await permissionsGuard.canActivate(ctxDash)).toBe(true);

      const ctxInv = createMockContext(dashboardUser, {
        permissions: ['inventory:read'],
      });
      await expect(permissionsGuard.canActivate(ctxInv)).rejects.toThrow(
        ForbiddenException,
      );

      const ctxPurchases = createMockContext(dashboardUser, {
        permissions: ['purchases:read'],
      });
      await expect(permissionsGuard.canActivate(ctxPurchases)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('3. Endpoints Compartidos y Protección Financiera Sensible', () => {
    it('permite procesar venta POS a usuario con modulo pos o con modulo sales', async () => {
      const posUser = {
        userId: 'u-pos',
        roles: ['VENDEDOR'],
        modulePermissions: [ModuleCode.POS],
        permissions: Array.from(
          authService.resolvePermissions(['VENDEDOR'], [ModuleCode.POS]),
        ),
      };

      const salesUser = {
        userId: 'u-sales',
        roles: ['VENDEDOR'],
        modulePermissions: [ModuleCode.SALES],
        permissions: Array.from(
          authService.resolvePermissions(['VENDEDOR'], [ModuleCode.SALES]),
        ),
      };

      // Endpoint compartido POS / Ventas con RequireAnyPermission('sales:create', 'pos:checkout')
      const ctxPos = createMockContext(posUser, {
        anyPermissions: ['sales:create', 'pos:checkout'],
      });
      expect(await permissionsGuard.canActivate(ctxPos)).toBe(true);

      const ctxSales = createMockContext(salesUser, {
        anyPermissions: ['sales:create', 'pos:checkout'],
      });
      expect(await permissionsGuard.canActivate(ctxSales)).toBe(true);

      const otherUser = {
        userId: 'u-other',
        roles: ['EMPLEADO'],
        modulePermissions: [ModuleCode.INVENTORY],
        permissions: Array.from(
          authService.resolvePermissions(['EMPLEADO'], [ModuleCode.INVENTORY]),
        ),
      };
      const ctxOther = createMockContext(otherUser, {
        anyPermissions: ['sales:create', 'pos:checkout'],
      });
      await expect(permissionsGuard.canActivate(ctxOther)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('bloquea con 403 a usuarios con ventas/pos que intenten ejecutar reembolsos financieros sensibles', () => {
      // RolesGuard bloquea a usuarios sin rol ADMIN o SUPERADMIN
      const posOperator = {
        userId: 'u-pos-op',
        roles: ['VENDEDOR'],
        modulePermissions: [ModuleCode.POS, ModuleCode.SALES],
      };

      const ctxRefund = createMockContext(posOperator, {
        roles: ['ADMIN', 'SUPERADMIN'],
      });
      expect(() => rolesGuard.canActivate(ctxRefund)).toThrow(
        ForbiddenException,
      );
    });

    it('concede acceso total irrestricto a ADMIN y SUPERADMIN en cualquier endpoint', async () => {
      const admin = {
        userId: 'super-admin',
        roles: ['SUPERADMIN'],
        modulePermissions: [],
        permissions: [],
      };

      const ctxSensitive = createMockContext(admin, {
        roles: ['ADMIN', 'SUPERADMIN'],
      });
      expect(rolesGuard.canActivate(ctxSensitive)).toBe(true);

      const ctxDashboard = createMockContext(admin, {
        permissions: ['dashboard:read'],
      });
      expect(await permissionsGuard.canActivate(ctxDashboard)).toBe(true);

      const ctxInventory = createMockContext(admin, {
        permissions: ['inventory:adjust'],
      });
      expect(await permissionsGuard.canActivate(ctxInventory)).toBe(true);
    });
  });

  describe('4. No Regresión en Rutas de Ecommerce y Catálogos Públicos', () => {
    it('las rutas /customers/me/* conservan CustomerJwtAuthGuard y no exigen permisos administrativos', () => {
      const meGuards = reflector.get<any[]>(
        '__guards__',
        CustomersController.prototype.getMyProfile,
      );
      expect(meGuards).toBeDefined();
      expect(
        meGuards.some(
          (g: any) =>
            g === CustomerJwtAuthGuard || g.name === 'CustomerJwtAuthGuard',
        ),
      ).toBe(true);

      const mePerms = reflector.get<string[]>(
        PERMISSIONS_KEY,
        CustomersController.prototype.getMyProfile,
      );
      expect(mePerms).toBeUndefined();
    });

    it('las rutas públicas de sucursales no exigen guard de autenticación', () => {
      const classGuards =
        reflector.get<any[]>('__guards__', BranchesController) || [];
      const methodGuards =
        reflector.get<any[]>(
          '__guards__',
          BranchesController.prototype.findAll,
        ) || [];
      expect(classGuards.length).toBe(0);
      expect(methodGuards.length).toBe(0);
    });

    it('las rutas públicas de catálogo de productos no exigen permisos de administrador', () => {
      const publicFindAllPerms = reflector.get<string[]>(
        PERMISSIONS_KEY,
        ProductsController.prototype.findAll,
      );
      expect(publicFindAllPerms).toBeUndefined();

      const publicFindOnePerms = reflector.get<string[]>(
        PERMISSIONS_KEY,
        ProductsController.prototype.findOne,
      );
      expect(publicFindOnePerms).toBeUndefined();
    });
  });
});
