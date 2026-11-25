const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

function loadRuntime(relative) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const source = fs.readFileSync(file, 'utf8');
    const compiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    vm.runInNewContext(compiled, { exports, Error, require(specifier) {
      assert.ok(specifier.startsWith('.'), `Unexpected runtime import: ${specifier}`);
      return load(path.resolve(path.dirname(file), specifier + '.ts'));
    } }, { filename: file });
    return exports;
  }
  return load(path.join(root, relative));
}

const mapper = loadRuntime('src/features/inventario/mappers/movement.mapper.ts');
const { ProveedorServiceError } = loadRuntime('src/features/proveedores/errors/proveedor-service.error.ts');
const { AuthServiceError } = loadRuntime('src/features/auth/errors/auth-service.error.ts');
const { DEFAULT_NOTIFICATION_FILTERS } = loadRuntime('src/features/notificaciones/constants/notification-filters.ts');
const plain = value => JSON.parse(JSON.stringify(value));

test('movement responsible names preserve exact spacing and channel fallbacks', () => {
  assert.equal(mapper.resolveResponsibleDisplayName({ firstName: 'Ana', lastName: 'Pérez' }, 'ECOMMERCE'), 'Ana Pérez');
  assert.equal(mapper.resolveResponsibleDisplayName({ firstName: ' Ana ', lastName: ' Pérez ' }, 'TIENDA_FISICA'), ' Ana   Pérez ');
  assert.equal(mapper.resolveResponsibleDisplayName(null, 'ECOMMERCE'), 'E-commerce');
  assert.equal(mapper.resolveResponsibleDisplayName(null, 'TIENDA_FISICA'), 'Sistema');
});

test('movement mapping preserves fields, nested references and input immutability', () => {
  const user = { id: 'u1', firstName: 'Ana', lastName: 'Pérez' };
  const detail = { id: 'd1', sku: 'SKU', size: 'M', color: '#000000' };
  const dto = Object.freeze({ id: 'm1', channel: 'TIENDA_FISICA', quantity: 2,
    responsibleUser: user, inventoryDetail: detail, responsibleDisplayName: 'old' });
  const mapped = mapper.mapMovementToViewModel(dto);
  assert.notEqual(mapped, dto);
  assert.equal(mapped.responsibleUser, user);
  assert.equal(mapped.inventoryDetail, detail);
  assert.deepEqual(plain(mapped), { ...dto, responsibleDisplayName: 'Ana Pérez' });
  assert.equal(dto.responsibleDisplayName, 'old');
});

test('movement array mapping preserves order, empty arrays and missing-user fallbacks', () => {
  assert.deepEqual(plain(mapper.mapMovementsToViewModels([])), []);
  const mapped = mapper.mapMovementsToViewModels([
    { id: 'first', responsibleUser: null, channel: 'ECOMMERCE' },
    { id: 'second', responsibleUser: null, channel: 'TIENDA_FISICA' },
  ]);
  assert.deepEqual(plain(mapped).map(row => [row.id, row.responsibleDisplayName]),
    [['first', 'E-commerce'], ['second', 'Sistema']]);
});

test('movement helpers retain errors for invalid runtime input', () => {
  assert.throws(() => mapper.mapMovementToViewModel(null), { name: 'TypeError' });
  assert.throws(() => mapper.mapMovementsToViewModels(null), { name: 'TypeError' });
});

test('ProveedorServiceError preserves Error identity, name, status and default payload', () => {
  const error = new ProveedorServiceError('No disponible', 503);
  assert.ok(error instanceof Error);
  assert.ok(error instanceof ProveedorServiceError);
  assert.equal(error.name, 'ProveedorServiceError');
  assert.equal(error.message, 'No disponible');
  assert.equal(error.status, 503);
  assert.equal(error.payload, null);
});

test('ProveedorServiceError preserves supplied payload reference and contents', () => {
  const payload = { message: ['Nombre requerido'], statusCode: 422 };
  const error = new ProveedorServiceError('Validación', 422, payload);
  assert.equal(error.payload, payload);
  assert.deepEqual(error.payload, payload);
});

test('AuthServiceError preserves Error identity and optional statusCode behavior', () => {
  const error = new AuthServiceError('timeout', 'Tiempo agotado');
  assert.ok(error instanceof Error);
  assert.ok(error instanceof AuthServiceError);
  assert.equal(error.name, 'AuthServiceError');
  assert.equal(error.message, 'Tiempo agotado');
  assert.equal(error.type, 'timeout');
  assert.equal(error.statusCode, undefined);
  assert.ok(Object.hasOwn(error, 'statusCode'));
  assert.equal(new AuthServiceError('unauthorized', 'Acceso denegado', 401).statusCode, 401);
});

test('notification defaults retain exact values and mutable data contract', () => {
  assert.deepEqual(plain(DEFAULT_NOTIFICATION_FILTERS), { module: 'ALL', priority: 'ALL', status: 'ALL' });
  assert.equal(Object.isFrozen(DEFAULT_NOTIFICATION_FILTERS), false);
  assert.equal(Object.getOwnPropertyDescriptor(DEFAULT_NOTIFICATION_FILTERS, 'module').writable, true);
});

test('pagination metadata, local extensions and purchase variant declarations retain exact structures', () => {
  const fixture = `
import type { PaginationMetadata } from '@/types/pagination.types';
import type { PageMeta } from '@/types/api-contract.types';
import type { PurchasesPaginationMetadata } from '@/features/compras/types/purchases.types';
import type { PaginationMeta as ProductsMeta } from '@/features/productos/types/pagination.types';
import type { PaginationMeta as SuppliersMeta } from '@/features/proveedores/types/proveedor.types';
import type { PaginationMetaDto } from '@/features/inventario/types/common.types';
import type { NotificationPaginationMeta } from '@/features/notificaciones/types/notification.types';
import type { AdminOrdersResponse } from '@/features/pedidos/types/orders';
import type { PurchaseVariantField, PurchaseVariantValue, PurchaseVariantErrors } from '@/features/compras/types/purchase-variant.types';
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Expect<T extends true> = T;
type Core = { page: number; limit: number; total: number; totalPages: number };
type CheckCore = Expect<Equal<PaginationMetadata, Core>>;
type CheckPurchases = Expect<Equal<PurchasesPaginationMetadata, Core>>;
type CheckProducts = Expect<Equal<ProductsMeta, Core>>;
type CheckSuppliers = Expect<Equal<SuppliersMeta, Core>>;
type CheckInventory = Expect<Equal<PaginationMetaDto, Readonly<Core>>>;
type CheckOrders = Expect<Equal<AdminOrdersResponse['meta'], Core>>;
type CheckNotifications = Expect<Equal<NotificationPaginationMeta, { page: number; limit: number; total: number; totalPages: number; unreadCount: number }>>;
type CheckPageMeta = Expect<Equal<PageMeta, { page: number; limit: number; total: number; totalPages: number; hasNextPage: boolean; hasPreviousPage: boolean }>>;
type CheckFields = Expect<Equal<PurchaseVariantField, 'size' | 'quantity' | 'unitCost' | 'color' | 'material' | 'colorBase' | 'colorDetail'>>;
type CheckValues = Expect<Equal<{ [K in keyof PurchaseVariantValue]: PurchaseVariantValue[K] }, {
  id: string; quantity: string; unitCost: string; catalogContext?: 'a' | 'b';
  size?: string | null; color?: string | null; material?: string | null; colorBase?: string | null; colorDetail?: string | null;
}>>;
type CheckErrors = Expect<Equal<PurchaseVariantErrors, Partial<Record<PurchaseVariantField | 'row', string>>>>;
`;
  // Compile an in-memory fixture without creating a file or altering tsconfig.
  const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
  const options = ts.parseJsonConfigFileContent(config.config, ts.sys, root).options;
  options.incremental = false;
  const virtual = path.join(root, 'tests', '__type-ownership-fixture__.ts');
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (file, version, onError, fresh) => path.resolve(file) === virtual
    ? ts.createSourceFile(file, fixture, version, true)
    : original(file, version, onError, fresh);
  const program = ts.createProgram([virtual], options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: file => file, getCurrentDirectory: () => root, getNewLine: () => '\n',
  }));
});
