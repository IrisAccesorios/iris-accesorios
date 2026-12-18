import assert from "node:assert/strict";
import test from "node:test";

const flow = await import("../src/features/orders/order-cancellation-flow.ts");

const order = (overrides = {}) => ({
  orderNumber: "A7K29P4Q",
  status: "PENDING",
  canCancel: true,
  financialStatus: null,
  ...overrides,
});

test("FE-07: muestra cancelar solo con canCancel=true", () => {
  assert.equal(flow.isOrderCancellationAllowed(order()), true);
});

test("FE-07: oculta cancelar cuando canCancel=false", () => {
  assert.equal(flow.isOrderCancellationAllowed(order({ canCancel: false })), false);
});

test("FE-07: no infiere cancelabilidad desde DELIVERED", () => {
  assert.equal(flow.isOrderCancellationAllowed(order({ status: "DELIVERED" })), true);
  assert.equal(flow.isOrderCancellationAllowed(order({ status: "DELIVERED", canCancel: false })), false);
});

test("FE-07: un pedido CANCELLED no expone acción si Backend lo marca no cancelable", () => {
  assert.equal(flow.isOrderCancellationAllowed(order({ status: "CANCELLED", canCancel: false })), false);
});

test("FE-07: construye el endpoint con orderNumber público", () => {
  assert.equal(flow.getCancelOrderPath("A7K29P4Q"), "/customers/me/orders/A7K29P4Q/cancel");
});

test("FE-07: codifica orderNumber sin agregar UUID ni customerId", () => {
  const path = flow.getCancelOrderPath("A 7");
  assert.equal(path, "/customers/me/orders/A%207/cancel");
  assert.equal(path.includes("customerId"), false);
});

test("FE-07: payload vacío permite confirmar sin motivo", () => {
  assert.deepEqual(flow.buildCancelOrderPayload("   "), {});
});

test("FE-07: motivo opcional se recorta", () => {
  assert.deepEqual(flow.buildCancelOrderPayload("  Ya no lo necesito  "), { reason: "Ya no lo necesito" });
});

test("FE-07: payload no serializa stock ni reservas", () => {
  const payload = flow.buildCancelOrderPayload("Cambio de decisión");
  assert.deepEqual(Object.keys(payload), ["reason"]);
});

test("FE-07: resultado exitoso fuerza estado CANCELLED", () => {
  assert.equal(flow.applyCancellationResult(order()).status, "CANCELLED");
});

test("FE-07: resultado exitoso invalida la acción localmente", () => {
  assert.equal(flow.applyCancellationResult(order()).canCancel, false);
});

test("FE-07: conserva financialStatus cuando Backend no lo devuelve", () => {
  assert.equal(flow.applyCancellationResult(order({ financialStatus: "PAID" })).financialStatus, "PAID");
});

test("FE-07: reembolso pendiente se comunica como pendiente", () => {
  const message = flow.getCancellationSuccessMessage("REFUND_PENDING");
  assert.match(message, /Reembolso pendiente/);
  assert.doesNotMatch(message, /complet/i);
});

test("FE-07: cancelación sin reembolso usa confirmación normal", () => {
  assert.equal(flow.getCancellationSuccessMessage(null), "Pedido cancelado correctamente.");
});

test("FE-07: 400 muestra error de solicitud inválida", () => {
  assert.match(flow.getCancellationErrorMessage(400), /solicitud no es válida/);
});

test("FE-07: 401 muestra error de sesión", () => {
  assert.match(flow.getCancellationErrorMessage(401), /sesi.n expiró/);
});

test("FE-07: 403 muestra error de permisos", () => {
  assert.match(flow.getCancellationErrorMessage(403), /permiso/);
});

test("FE-07: 404 invalida el pedido visible", () => {
  assert.match(flow.getCancellationErrorMessage(404), /ya no está disponible/);
  assert.equal(flow.shouldRefreshAfterCancellationError(404), true);
});

test("FE-07: 409 informa carrera de estado y requiere refresh", () => {
  assert.match(flow.getCancellationErrorMessage(409), /cambió de estado/);
  assert.equal(flow.shouldRefreshAfterCancellationError(409), true);
});

test("FE-07: errores no contemplados mantienen mensaje seguro", () => {
  assert.match(flow.getCancellationErrorMessage(500), /No fue posible cancelar/);
});

test("FE-07: solo un refresh es necesario para reconciliar un 409", () => {
  assert.equal(flow.shouldRefreshAfterCancellationError(409), true);
});

test("FE-07: doble submit queda bloqueado mientras hay request", () => {
  assert.equal(flow.canSubmitCancellation(true), false);
  assert.equal(flow.canSubmitCancellation(false), true);
});

test("FE-07: cancelar no duplica pedidos en la colección", () => {
  const orders = [order(), order({ orderNumber: "B8L30R5S" })];
  const updated = orders.map((item) => item.orderNumber === order().orderNumber ? flow.applyCancellationResult(item) : item);
  assert.equal(updated.length, orders.length);
  assert.equal(new Set(updated.map((item) => item.orderNumber)).size, orders.length);
});

test("FE-07: etiquetas de confirmación son accesibles y explícitas", () => {
  assert.equal(flow.CANCELLATION_CONFIRM_LABEL, "Confirmar cancelación");
  assert.equal(flow.CANCELLATION_CANCEL_LABEL, "Volver");
});
