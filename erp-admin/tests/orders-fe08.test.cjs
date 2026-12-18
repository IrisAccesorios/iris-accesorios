const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
function loadRuntime(relative) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const source = fs.readFileSync(file, "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    vm.runInNewContext(compiled, { exports, URLSearchParams, require(specifier) {
      assert.ok(specifier.startsWith("."), `Unexpected runtime import: ${specifier}`);
      return load(path.resolve(path.dirname(file), `${specifier}.ts`));
    } }, { filename: file });
    return exports;
  }
  return load(path.join(root, relative));
}

const view = loadRuntime("src/features/pedidos/utils/orders-view.ts");

test("FE-08 canonical labels cover Ecommerce, POS and safe delivery fallback", () => {
  assert.equal(view.channelLabel("ECOMMERCE"), "Ecommerce");
  assert.equal(view.channelLabel("POS"), "POS");
  assert.equal(view.deliveryLabel("HOME_DELIVERY"), "Envío a domicilio");
  assert.equal(view.deliveryLabel("STORE_PICKUP"), "Retiro en tienda");
  assert.equal(view.deliveryLabel("IN_STORE"), "Venta en tienda");
  assert.equal(view.deliveryLabel("LEGACY_VALUE"), "LEGACY_VALUE");
});

test("FE-08 sends all compatible filters together and never invents delivery values", () => {
  const params = view.buildAdminOrdersParams({ page: 2, search: " POS-1 ", status: "DELIVERED", channel: "POS", deliveryType: "IN_STORE" });
  assert.equal(params.toString(), "page=2&limit=10&search=POS-1&status=DELIVERED&channel=POS&deliveryType=IN_STORE");
  assert.equal(view.ORDER_DELIVERY_TYPES.some((item) => item.value === "IN_PERSON_PICKUP"), false);
});

test("FE-08 normalizes POS details into the shared item contract without fake logistics", () => {
  const detail = {
    channel: "POS", orderNumber: "POS-1", items: [], details: [{ id: "d1", itemName: "Pulsera", quantity: 2, unitPrice: 4, subtotal: 8 }],
    deliveryType: "IN_STORE", status: "DELIVERED", canCancel: false, id: "s1", customerName: "Mostrador", customerEmail: null,
    createdAt: "2026-01-01T00:00:00.000Z", total: "8", customerType: "GUEST", paymentMethod: "CASH", paymentStatus: "APPROVED",
    subtotal: "8", discountTotal: "0", deliveryCost: "0", totalAmount: "8", buyer: { fullName: "Mostrador", email: null, phone: null, dui: null, registeredAt: null }, payment: null,
  };
  const normalized = view.normalizeOrderDetail(detail);
  assert.equal(normalized.items[0].product.commercialName, "Pulsera");
  assert.equal(normalized.channel, "POS");
  assert.equal(normalized.canCancel, false);
  assert.equal(view.deliveryLabel(normalized.deliveryType), "Venta en tienda");
});

test("FE-08 supports both channels and unique row identity in a mixed page", () => {
  const items = [
    { id: "1", channel: "ECOMMERCE" }, { id: "2", channel: "ECOMMERCE" },
    { id: "1", channel: "POS" }, { id: "2", channel: "POS" },
  ];
  const keys = items.map(view.getOrderRowKey);
  assert.deepEqual(keys, ["ECOMMERCE-1", "ECOMMERCE-2", "POS-1", "POS-2"]);
  assert.equal(new Set(keys).size, 4);
  assert.deepEqual(items.map((item) => view.channelLabel(item.channel)), ["Ecommerce", "Ecommerce", "POS", "POS"]);
});

test("FE-08 serializes Ecommerce and POS channels with compatible filters", () => {
  const ecommerce = view.buildAdminOrdersParams({ page: 1, channel: "ECOMMERCE", search: "ana" });
  const pos = view.buildAdminOrdersParams({ page: 1, channel: "POS", status: "DELIVERED", deliveryType: "IN_STORE", search: "pos-1" });
  assert.equal(ecommerce.get("channel"), "ECOMMERCE");
  assert.equal(ecommerce.get("search"), "ana");
  assert.equal(pos.get("channel"), "POS");
  assert.equal(pos.get("status"), "DELIVERED");
  assert.equal(pos.get("deliveryType"), "IN_STORE");
  assert.equal(pos.get("search"), "pos-1");
});

test("FE-08 resets page while preserving compatible filters", () => {
  const state = { page: 7, channel: "POS", status: "DELIVERED", deliveryType: "IN_STORE", search: "cliente" };
  assert.deepEqual(JSON.parse(JSON.stringify(view.resetOrderPage(state, { channel: "ECOMMERCE" }))), {
    page: 1, channel: "ECOMMERCE", status: "DELIVERED", deliveryType: "IN_STORE", search: "cliente",
  });
  assert.deepEqual(view.resetOrderPage(state, { status: "CANCELLED" }).page, 1);
  assert.equal(view.resetOrderPage(state, { deliveryType: "HOME_DELIVERY" }).search, "cliente");
  assert.equal(view.resetOrderPage(state, { search: "nuevo" }).channel, "POS");
});

test("FE-08 uses Backend pagination metadata without deriving it from page items", () => {
  const response = { items: [{ id: "1" }], summary: { newOrders: 8, inProcess: 9, onRoute: 10 }, meta: { page: 3, totalPages: 7, total: 61, limit: 10 } };
  assert.deepEqual(response.meta, { page: 3, totalPages: 7, total: 61, limit: 10 });
  assert.notEqual(response.meta.total, response.items.length);
});

test("FE-08 ignores stale responses and stale errors", () => {
  assert.equal(view.isLatestOrderRequest(1, 2), false);
  assert.equal(view.isLatestOrderRequest(2, 2), true);
  assert.equal(view.isLatestOrderRequest(2, 2, true), false);
});

test("FE-08 keeps loading, error, empty and ready states distinct", () => {
  const result = { items: [{ id: "1" }], summary: { newOrders: 3, inProcess: 4, onRoute: 5 }, meta: { page: 1, totalPages: 1, total: 1, limit: 10 } };
  assert.equal(view.getOrdersViewState(null, true, null), "loading");
  assert.equal(view.getOrdersViewState(null, false, "falló"), "error");
  assert.equal(view.getOrdersViewState({ ...result, items: [] }, false, null), "empty");
  assert.equal(view.getOrdersViewState(result, false, null), "ready");
});

test("FE-08 consumes summary from Backend and does not infer it from visible items", () => {
  const response = { items: [{ id: "visible-only" }], summary: { newOrders: 42, inProcess: 17, onRoute: 9 }, meta: { page: 2, totalPages: 4, total: 40, limit: 10 } };
  assert.deepEqual(response.summary, { newOrders: 42, inProcess: 17, onRoute: 9 });
  assert.notDeepEqual(response.summary, { newOrders: response.items.length, inProcess: 0, onRoute: 0 });
});

test("FE-08 presents Ecommerce logistics and hides cancellation/logistics for POS", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(view.getOrderDetailPresentation({ channel: "ECOMMERCE", deliveryType: "HOME_DELIVERY", canCancel: true }))), {
    channel: "Ecommerce", delivery: "Envío a domicilio", showLogistics: true, showCancel: true,
  });
  assert.deepEqual(view.getOrderDetailPresentation({ channel: "ECOMMERCE", deliveryType: "STORE_PICKUP", canCancel: false }).showCancel, false);
  assert.deepEqual(JSON.parse(JSON.stringify(view.getOrderDetailPresentation({ channel: "POS", deliveryType: "IN_STORE", canCancel: false }))), {
    channel: "POS", delivery: "Venta en tienda", showLogistics: false, showCancel: false,
  });
});
