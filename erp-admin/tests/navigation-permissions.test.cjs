const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      experimentalDecorators: true,
    },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require(specifier) {
      if (Object.hasOwn(dependencies, specifier)) return dependencies[specifier];
      if (specifier === 'react' || specifier === 'react/jsx-runtime') return require(specifier);
      throw new Error('Unexpected dependency: ' + specifier);
    },
  }, { filename: file });
  return exports;
}

const moduleCodes = load('../backend/src/module/users/enums/module-code.enum.ts');
const catalog = load('../backend/src/module/permissions/constants/module-catalog.constant.ts', {
  '../../users/enums/module-code.enum': moduleCodes,
});
const { AuthorizationService } = load('../backend/src/module/auth/services/authorization.service.ts', {
  '@nestjs/common': { Injectable: () => () => {} },
  '../../users/enums/module-code.enum': moduleCodes,
  '../../permissions/constants/module-catalog.constant': catalog,
});
class ForbiddenException extends Error {}
const { PermissionsGuard } = load('../backend/src/common/guards/permissions.guard.ts', {
  '@nestjs/common': { Injectable: () => () => {}, ForbiddenException },
  '../decorators/permissions.decorator': { PERMISSIONS_KEY: 'required', REQUIRE_ANY_PERMISSION_KEY: 'any' },
});
const permissionService = load('src/services/auth/permissions.service.ts');
const rules = load('src/constants/route-permissions.ts', {
  '@/services/auth/permissions.service': permissionService,
});
const { canAccessRoute, getFirstAllowedRoute, getRouteAccess, isRouteOrChild } = rules;
const authorization = new AuthorizationService();
const { ModuleCode } = moduleCodes;
const resolve = (role, modules = []) => Array.from(authorization.resolvePermissions([role], modules));
const admin = { permissions: resolve('ADMIN'), hasDashboardScope: true };
const employee = { permissions: resolve('EMPLEADO', [ModuleCode.POS]) };

const Link = ({ children, ...props }) => React.createElement('a', props, children);
const icon = (props) => React.createElement('svg', props);
const icons = new Proxy({}, { get: () => icon });
const { sidebarItems } = load('src/components/layout/sidebar/sidebar-items.ts', { 'lucide-react': icons });
const { ModulePermissionsField, withoutDashboardModule } = load('src/features/equipo/components/ModulePermissionsField.tsx');

test('employee module selection disables Dashboard and drops existing assignments from the payload', () => {
  const selectedModules = ['dashboard', 'suppliers'];
  const html = renderToStaticMarkup(React.createElement(ModulePermissionsField, {
    options: [
      { code: 'dashboard', label: 'Dashboard', description: '' },
      { code: 'suppliers', label: 'Proveedores', description: '' },
    ],
    selectedModules,
    onChange() {},
  }));
  const dashboardInput = html.match(/<input[^>]*value="dashboard"[^>]*>/)?.[0];
  assert.match(dashboardInput, /disabled/);
  assert.doesNotMatch(dashboardInput, /checked/);
  assert.match(html, /Solo los administradores tienen acceso al Dashboard/);
  assert.deepEqual(Array.from(withoutDashboardModule(selectedModules)), ['suppliers']);
});
const item = load('src/components/layout/sidebar/SidebarItem.tsx', { 'next/link': { default: Link } });
let pathname = '/dashboard';
let auth = {};
const navigation = { usePathname: () => pathname, useRouter: () => ({}) };
const sidebar = load('src/components/layout/sidebar/Sidebar.tsx', {
  'next/navigation': navigation,
  'lucide-react': icons,
  '@/constants/route-permissions': rules,
  '../Logo': { default: () => null },
  './SidebarItem': item,
  './sidebar-items': { sidebarItems },
});
const breadcrumb = load('src/components/layout/topbar/Breadcrumb.tsx', {
  'next/navigation': navigation,
  'next/link': { default: Link },
  'lucide-react': icons,
  '@/constants/route-permissions': rules,
  '../sidebar/sidebar-items': { sidebarItems },
});
const moduleHeader = load('src/components/ui/ModuleHeader.tsx');
const productsPage = load('src/app/(erp)/productos/page.tsx', {
  '@/components/ui/ModuleHeader': moduleHeader,
  '@/features/productos/components/ProductsCatalog': { ProductsCatalog: () => null },
});
const { DashboardView } = load('src/features/dashboard/components/DashboardView.tsx', {
  'lucide-react': icons,
  '@/features/dashboard/hooks/useDashboard': {
    useDashboard: () => ({ updating: true, kpis: {} }),
  },
  './DashboardDateFilters': { DashboardDateFilters: () => null },
  './DashboardKpiCard': { DashboardKpiCard: () => null },
  './DashboardInsights': { DashboardInsights: () => null },
});
const authContext = { useAuth: () => auth };
const unavailable = load('src/features/auth/components/ERPAccessUnavailable.tsx', {
  'next/navigation': navigation,
  '@/contexts/AuthContext': authContext,
});
const layout = load('src/app/(erp)/layout.tsx', {
  'next/navigation': navigation,
  '@/constants/route-permissions': rules,
  '@/contexts/AuthContext': authContext,
  '@/features/auth/components/ERPAccessUnavailable': unavailable,
  '@/components/layout/sidebar/Sidebar': sidebar,
  '@/components/layout/topbar/Topbar': { default: () => null },
});
const content = load('src/app/(erp)/contenido/page.tsx', {
  'next/link': { default: Link },
  '@/constants/route-permissions': rules,
  '@/contexts/AuthContext': authContext,
});
const entry = load('src/features/auth/components/ErpEntryPage.tsx', {
  'next/navigation': navigation,
  '@/constants/route-permissions': rules,
  '@/contexts/AuthContext': authContext,
  './ERPAccessUnavailable': unavailable,
});

const accessFor = (permissions, hasDashboardScope) => getRouteAccess({ permissions, hasDashboardScope });
const render = (component, props, children) =>
  renderToStaticMarkup(React.createElement(component.default, props, children));
const hrefs = (markup) => Array.from(markup.matchAll(/href="([^"]+)"/g), ([, href]) => href);
const urlList = (user, currentPath = '/dashboard', isOpen = false) => {
  pathname = currentPath;
  return render(sidebar, { routeAccess: getRouteAccess(user), isOpen, onClose() {} });
};

test('ADMIN, SUPERADMIN and an EMPLEADO with POS receive navigation based on Backend grants', () => {
  const allLinks = sidebarItems.map(({ href }) => href);
  assert.deepEqual(hrefs(urlList(admin)), Array.from(allLinks));
  assert.deepEqual(hrefs(urlList({ permissions: resolve('SUPERADMIN'), hasDashboardScope: true })), Array.from(allLinks));
  assert.deepEqual(hrefs(urlList(employee, '/punto-venta')), ['/punto-venta']);
  assert.match(urlList(employee, '/punto-venta'), /href="\/punto-venta" aria-current="page"|aria-current="page"[^>]+href="\/punto-venta"/);
  assert.match(urlList(employee), /<svg/);
  assert.equal(getFirstAllowedRoute(getRouteAccess(employee)), '/punto-venta');
  assert.equal(canAccessRoute('/punto-venta', getRouteAccess(employee)), true);
  assert.equal(canAccessRoute('/equipo', getRouteAccess(employee)), false);
  assert.equal(canAccessRoute('/notificaciones', getRouteAccess(employee)), true);
});

test('a role or an unknown permission cannot grant access by itself', () => {
  assert.deepEqual(hrefs(urlList({ permissions: resolve('EMPLEADO') })), []);
  assert.deepEqual(hrefs(urlList({ permissions: ['unknown:read', 'sales:read', 'pos:read'] })), []);
  assert.equal(canAccessRoute('/pedidos', accessFor(resolve('EMPLEADO', [ModuleCode.SALES]))), false);
  assert.equal(canAccessRoute('/pedidos', accessFor(resolve('EMPLEADO', [ModuleCode.ORDERS]))), true);
  assert.equal(canAccessRoute('/notificaciones', accessFor(['notifications:read'])), false);
  assert.equal(getFirstAllowedRoute(getRouteAccess()), null);
  assert.equal(getFirstAllowedRoute(accessFor(['unknown:read'])), null);
});

test('ERP and Backend agree on exact permission codes and aliases', () => {
  const cases = [
    ['/equipo', 'users:read', 'users:read', true],
    ['/equipo', 'users:read', 'USERS_READ', true],
    ['/equipo', 'users:read', 'USERS:READ', false],
    ['/equipo', 'users:read', ' users:read ', false],
    ['/dashboard', 'dashboard:read', 'dashboard:read', true],
    ['/dashboard', 'dashboard:read', 'DASHBOARD_READ', true],
    ['/dashboard', 'dashboard:read', 'DASHBOARD:READ', false],
    ['/notificaciones', 'notifications.read', 'notifications.read', true],
    ['/notificaciones', 'notifications.read', 'NOTIFICATIONS.READ', true],
    ['/notificaciones', 'notifications.read', 'notifications:read', false],
    ['/contenido/pagina-inicio', 'CONTENT_READ', 'CONTENT_READ', true],
    ['/contenido/pagina-inicio', 'CONTENT_READ', 'content:read', true],
    ['/contenido/pagina-inicio', 'CONTENT_READ', 'content_read', false],
  ];

  for (const [route, required, grant, allowed] of cases) {
    const user = { rol: 'EMPLEADO', permissions: [grant], hasDashboardScope: true };
    const guard = new PermissionsGuard({
      getAllAndOverride: (key) => key === 'required' ? [required] : undefined,
    });
    const context = {
      getHandler() {},
      getClass() {},
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    };
    if (allowed) {
      assert.equal(guard.canActivate(context), true, grant);
    } else {
      assert.throws(() => guard.canActivate(context), ForbiddenException, grant);
    }
    assert.equal(canAccessRoute(route, getRouteAccess(user)), allowed, grant);
  }
  assert.deepEqual(hrefs(urlList({ permissions: ['USERS_READ'] }, '/equipo')), ['/equipo']);
});

test('Dashboard requires both the permission and verified scope in the menu, layout and entry route', () => {
  const scoped = { rol: 'EMPLEADO', permissions: ['dashboard:read'], hasDashboardScope: true };
  const unscoped = { rol: 'EMPLEADO', permissions: ['dashboard:read'], hasDashboardScope: false };
  const unscopedWithPos = { ...unscoped, permissions: ['dashboard:read', 'pos:access'] };
  const renderDashboard = (user) => {
    pathname = '/dashboard';
    auth = { user, isAuthenticated: true, isInitializing: false, mustChangePassword: false };
    return render(layout, {}, 'Dashboard protegido');
  };

  assert.match(renderDashboard(admin), /Dashboard protegido/);
  assert.match(renderDashboard(scoped), /Dashboard protegido/);
  assert.deepEqual(hrefs(urlList(scoped)), ['/dashboard']);
  assert.equal(getFirstAllowedRoute(getRouteAccess(scoped)), '/dashboard');
  assert.deepEqual(hrefs(urlList(unscopedWithPos)), ['/punto-venta']);
  assert.doesNotMatch(renderDashboard(unscopedWithPos), /Dashboard protegido/);
  assert.equal(getFirstAllowedRoute(getRouteAccess(unscopedWithPos)), '/punto-venta');
  assert.match(renderDashboard(unscoped), /Acceso no disponible/);
  assert.match(render(entry), /Acceso no disponible/);
  assert.equal(getFirstAllowedRoute(getRouteAccess(unscoped)), null);
  assert.equal(canAccessRoute('/dashboard', accessFor(['dashboard:read'])), false);
  assert.equal(canAccessRoute('/dashboard', accessFor(['pos:access'], true)), false);
  auth = {};
});

test('public supplier route and nested segment matching keep their existing spelling and priority', () => {
  const grants = resolve('EMPLEADO', [ModuleCode.SUPPLIERS]);
  assert.deepEqual(hrefs(urlList({ permissions: grants }, '/Provedor')), ['/Provedor']);
  assert.equal(getFirstAllowedRoute(accessFor(grants)), '/Provedor');
  assert.equal(getFirstAllowedRoute(accessFor([...grants, 'dashboard:read'], true)), '/dashboard');
  assert.equal(getFirstAllowedRoute(accessFor([...grants, 'purchases:read'])), '/Provedor');
  for (const pathname of ['/Provedor', '/Provedor/', '/Provedor/example/editar']) {
    assert.equal(canAccessRoute(pathname, accessFor(grants)), true);
    assert.equal(canAccessRoute(pathname, getRouteAccess()), false);
    assert.equal(isRouteOrChild(pathname, '/Provedor'), true);
  }
  for (const pathname of ['/Provedor-extra', '/productos', '/proveedores']) {
    assert.equal(isRouteOrChild(pathname, '/Provedor'), false);
  }
  assert.equal(fs.existsSync('src/app/(erp)/Provedor/page.tsx'), true);
  assert.equal(fs.existsSync('src/app/(erp)/proveedores'), false);
  assert.equal(fs.existsSync('src/app/(erp)/usuarios'), false);
});

test('Contenido exposes only authorized children and survives when only Sucursales is granted', () => {
  const products = { permissions: resolve('EMPLEADO', [ModuleCode.PRODUCTS]) };
  const cms = { permissions: resolve('EMPLEADO', [ModuleCode.CMS]) };
  const sectionsFor = (user) => {
    auth = { user };
    return hrefs(render(content));
  };
  assert.deepEqual(hrefs(urlList(products, '/contenido/sucursales')), ['/productos', '/contenido']);
  assert.deepEqual(sectionsFor(products), ['/contenido/sucursales']);
  assert.deepEqual(sectionsFor(cms), [
    '/contenido/pagina-inicio', '/contenido/sobre-nosotros',
    '/contenido/terminos-condiciones', '/contenido/politicas-privacidad',
  ]);
  assert.equal(sectionsFor(admin).length, 5);
  assert.deepEqual(sectionsFor(employee), []);
  assert.equal(canAccessRoute('/contenido/', getRouteAccess(products)), true);
  assert.equal(canAccessRoute('/contenido/sucursales', getRouteAccess(cms)), false);
  assert.equal(canAccessRoute('/contenido/pagina-inicio/hero-banner', getRouteAccess(cms)), true);
  assert.equal(canAccessRoute('/contenido/pagina-inicio/hero-banner', getRouteAccess(products)), false);
  assert.equal(canAccessRoute('/contenido/pagina-inicio-extra', getRouteAccess(cms)), false);
  assert.equal(canAccessRoute('/contenido/sin-regla', getRouteAccess(products)), false);
  assert.equal(getFirstAllowedRoute(accessFor(['branches:read'])), '/contenido/sucursales');
  for (const code of ['CONTENT_READ', 'content:read']) {
    assert.equal(getFirstAllowedRoute(accessFor([code])), '/contenido');
  }
  assert.equal(getFirstAllowedRoute(accessFor(['content_read'])), null);
});

test('Dashboard has no breadcrumb or visible heading and keeps its description and refresh indicator', () => {
  pathname = '/dashboard';
  assert.equal(render(breadcrumb, { routeAccess: getRouteAccess(admin) }), '');
  const markup = renderToStaticMarkup(React.createElement(DashboardView));
  assert.match(markup, /<h1 class="sr-only">Dashboard<\/h1>/);
  assert.doesNotMatch(markup, /erp-page-title|\bAdmin\b/);
  assert.match(markup, /Monitorea los indicadores del negocio y del comercio electrónico\./);
  assert.match(markup, /Actualizando información/);
  assert.match(markup, /Indicadores principales/);
});

test('other modules keep their visible heading and breadcrumb without an orphan separator', () => {
  pathname = '/productos';
  const markup = render(breadcrumb, { routeAccess: getRouteAccess(admin) });
  assert.match(markup, /aria-current="page"[^>]*>Productos</);
  assert.doesNotMatch(markup, /\bAdmin\b|<svg/);
  assert.match(render(productsPage), /<h1 class="erp-page-title">Productos<\/h1>/);
});

test('nested breadcrumbs keep only authorized ancestor links', () => {
  pathname = '/contenido/pagina-inicio/hero-banner';
  const markup = render(breadcrumb, { routeAccess: getRouteAccess(admin) });
  assert.deepEqual(hrefs(markup), ['/contenido', '/contenido/pagina-inicio']);
  assert.match(markup, /aria-current="page"[^>]*>Banner principal</);
  assert.doesNotMatch(markup, /\bAdmin\b/);
  assert.equal((markup.match(/<svg\b/g) ?? []).length, 2);
  assert.deepEqual(hrefs(render(breadcrumb, { routeAccess: accessFor(['branches:read']) })), ['/contenido']);
  pathname = '/contenido/sucursales';
  assert.deepEqual(hrefs(render(breadcrumb, { routeAccess: accessFor(['branches:read']) })), ['/contenido']);
  assert.deepEqual(hrefs(render(breadcrumb, { routeAccess: getRouteAccess(admin) })), ['/contenido']);
  pathname = '/punto-venta';
  assert.deepEqual(hrefs(render(breadcrumb, { routeAccess: getRouteAccess(employee) })), []);
});

test('layout denies missing permissions and does not render protected children during initialization or redirects', () => {
  pathname = '/equipo';
  const view = (user, changes = {}) => {
    auth = { user, isAuthenticated: Boolean(user), isInitializing: false, mustChangePassword: false, ...changes };
    return render(layout, {}, 'Contenido protegido de prueba');
  };
  assert.doesNotMatch(view(admin, { isInitializing: true }), /Contenido protegido de prueba|Navegación principal/);
  assert.doesNotMatch(view(null), /Contenido protegido de prueba|Navegación principal/);
  assert.doesNotMatch(view(admin, { mustChangePassword: true }), /Contenido protegido de prueba|Navegación principal/);
  assert.match(view({ rol: 'ADMIN' }), /Acceso no disponible/);
  assert.match(view(employee), /Validando sesión/);
  assert.doesNotMatch(view(employee), /Contenido protegido de prueba|Navegación principal/);
  assert.match(view(admin), /Contenido protegido de prueba/);
  pathname = '/punto-venta';
  assert.match(view(employee), /Contenido protegido de prueba/);
});

test('every ERP page has an explicit or inherited permission rule', () => {
  const root = 'src/app/(erp)';
  for (const entry of fs.readdirSync(root, { recursive: true })) {
    if (path.basename(entry) !== 'page.tsx') continue;
    const route = '/' + path.dirname(entry).replaceAll(path.sep, '/').replace(/\[[^\]]+\]/g, 'ejemplo');
    assert.equal(canAccessRoute(route, getRouteAccess(admin)), true, route);
    assert.equal(canAccessRoute(route, getRouteAccess()), false, route);
  }
  assert.equal(canAccessRoute('/desconocida', getRouteAccess(admin)), false);
});

test('closed drawer removes mobile navigation from focus while preserving the desktop sidebar', () => {
  assert.match(urlList(admin), /invisible -translate-x-full/);
  assert.match(urlList(admin), /lg:visible/);
  assert.doesNotMatch(urlList(admin, '/dashboard', true), /invisible -translate-x-full/);
});
