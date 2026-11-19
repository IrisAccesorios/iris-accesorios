const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function source(file) {
  return ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
}
function compile(text) {
  return ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}
function load(file, requireDependency) {
  const exports = {};
  vm.runInNewContext(compile(fs.readFileSync(file, 'utf8')), { exports, require: requireDependency });
  return exports;
}
const { ROUTE_PERMISSIONS, getFirstAllowedRoute } = load('src/constants/route-permissions.ts');
const { sidebarItems } = load('src/components/layout/sidebar/sidebar-items.ts', specifier => {
  assert.equal(specifier, 'lucide-react');
  return new Proxy({}, { get: () => () => null });
});

// Exercise the actual layout declarations without mounting React or accessing a server.
const layout = source('src/app/(erp)/layout.tsx');
const layoutFunction = layout.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'ERPLayout');
const names = ['currentRouteEntry', 'requiredPermission', 'hasRoutePermission'];
const declarations = layoutFunction.body.statements.filter(node => ts.isVariableStatement(node) &&
  node.declarationList.declarations.some(declaration => names.includes(declaration.name.getText(layout))));
assert.equal(declarations.length, names.length);
const matchPermission = vm.runInNewContext(compile(
  'function matchPermission(pathname, permissions) {\n' +
  declarations.map(node => node.getText(layout)).join('\n') +
  '\nreturn { requiredPermission, hasRoutePermission }; }\nmatchPermission;'
), { ROUTE_PERMISSIONS });

// Read the production Sidebar active expression rather than duplicating its matching rule.
const sidebar = source('src/components/layout/sidebar/Sidebar.tsx');
const activeExpressions = [];
function visit(node) {
  if (ts.isJsxAttribute(node) && node.name.getText(sidebar) === 'active') {
    activeExpressions.push(node.initializer.expression.getText(sidebar));
  }
  ts.forEachChild(node, visit);
}
visit(sidebar);
assert.equal(activeExpressions.length, 1);
const isActive = vm.runInNewContext('(pathname, item) => (' + activeExpressions[0] + ')');
const supplierItem = sidebarItems.find(item => item.permission === 'suppliers:read');

const unrelatedRoutes = [
  ['/dashboard', 'dashboard:read'], ['/productos', 'products:read'],
  ['/pedidos', 'orders:read'], ['/punto-venta', 'pos:access'],
  ['/inventario', 'inventory:read'], ['/clientes', 'customers:read'],
  ['/equipo', 'users:read'], ['/compras', 'purchases:read'], ['/contenido', 'CONTENT_READ'],
];

test('supplier-only navigation resolves the existing public URL', () => {
  assert.equal(getFirstAllowedRoute(['suppliers:read']), '/Provedor');
  assert.equal(ROUTE_PERMISSIONS['/Provedor'], 'suppliers:read');
  assert.equal(Object.hasOwn(ROUTE_PERMISSIONS, '/proveedores'), false);
});

test('Sidebar and all permission metadata agree without changing its href', () => {
  assert.equal(supplierItem.href, '/Provedor');
  assert.equal(supplierItem.permission, 'suppliers:read');
  for (const item of sidebarItems) assert.equal(ROUTE_PERMISSIONS[item.href], item.permission);
});

test('actual layout requires supplier permission on the real URL', () => {
  assert.equal(matchPermission('/Provedor', ['suppliers:read']).requiredPermission, 'suppliers:read');
  assert.equal(matchPermission('/Provedor', ['suppliers:read']).hasRoutePermission, true);
  assert.equal(matchPermission('/Provedor', ['products:read']).hasRoutePermission, false);
  assert.equal(getFirstAllowedRoute(['products:read']), '/productos');
});

test('nested supplier paths and Sidebar active state retain segment matching', () => {
  for (const pathname of ['/Provedor', '/Provedor/', '/Provedor/example/editar']) {
    assert.equal(matchPermission(pathname, []).requiredPermission, 'suppliers:read');
    assert.equal(matchPermission(pathname, []).hasRoutePermission, false);
    assert.equal(isActive(pathname, supplierItem), true);
  }
  for (const pathname of ['/Provedor-extra', '/productos', '/proveedores']) {
    assert.equal(isActive(pathname, supplierItem), false);
  }
});

test('unrelated routes preserve matching, permissions and first destinations', () => {
  for (const [route, permission] of unrelatedRoutes) {
    assert.equal(getFirstAllowedRoute([permission]), route);
    for (const pathname of [route, route + '/example/editar']) {
      assert.equal(matchPermission(pathname, [permission]).requiredPermission, permission);
      assert.equal(matchPermission(pathname, [permission]).hasRoutePermission, true);
      assert.equal(matchPermission(pathname, []).hasRoutePermission, false);
    }
  }
});

test('empty or unknown permissions preserve null fallback and deny registered routes', () => {
  assert.equal(getFirstAllowedRoute(), null);
  assert.equal(getFirstAllowedRoute([]), null);
  assert.equal(getFirstAllowedRoute(['unknown:read']), null);
  assert.equal(matchPermission('/Provedor', []).hasRoutePermission, false);
  // Unregistered path policy is intentionally unchanged in this metadata-only fix.
  assert.equal(matchPermission('/unregistered', []).hasRoutePermission, true);
});

test('mixed permissions preserve existing navigation priority', () => {
  assert.equal(getFirstAllowedRoute(['suppliers:read', 'dashboard:read']), '/dashboard');
  assert.equal(getFirstAllowedRoute(['suppliers:read', 'products:read']), '/productos');
  assert.equal(getFirstAllowedRoute(['purchases:read', 'suppliers:read']), '/Provedor');
});

test('public route remains in place without an alias page or redirect configuration', () => {
  assert.equal(fs.existsSync('src/app/(erp)/Provedor/page.tsx'), true);
  assert.equal(fs.existsSync('src/app/(erp)/proveedores'), false);
});
