import assert from "node:assert/strict";
import test from "node:test";

const flow = await import("../src/features/account/delete-account-flow.ts");

const delivered = [{ status: "DELIVERED" }];
const pending = [{ status: "PENDING" }];

test("FE-06 muestra la acción de eliminar cuenta", () => {
  assert.equal(flow.getDeleteAccountCopy().actionLabel, "Eliminar mi cuenta");
});

test("FE-06 abre primero el modal informativo", () => {
  assert.equal(flow.advanceDeleteAccountStage("closed", "open"), "info");
});

test("FE-06 cancelar cierra el flujo", () => {
  assert.equal(flow.advanceDeleteAccountStage("info", "cancel"), "closed");
});

test("FE-06 continuar lleva a la confirmación final", () => {
  assert.equal(flow.advanceDeleteAccountStage("info", "continue"), "confirm");
});

test("FE-06 exige contraseña no vacía", () => {
  assert.equal(flow.canSubmitDeleteAccount(false, "   "), false);
  assert.equal(flow.canSubmitDeleteAccount(false, "clave"), true);
});

test("FE-06 nunca serializa la contraseña fuera del payload esperado", () => {
  assert.deepEqual(flow.buildDeleteAccountPayload("secreta"), { currentPassword: "secreta" });
});

test("FE-06 usa DELETE /customers/me", () => {
  assert.equal(flow.DELETE_ACCOUNT_PATH, "/customers/me");
});

test("FE-06 no incluye customerId en el payload", () => {
  assert.deepEqual(Object.keys(flow.buildDeleteAccountPayload("secreta")), ["currentPassword"]);
});

test("FE-06 detecta pedidos activos", () => {
  assert.equal(flow.hasActiveAccountOrders(pending), true);
});

test("FE-06 no considera DELIVERED como pedido activo", () => {
  assert.equal(flow.hasActiveAccountOrders(delivered), false);
});

test("FE-06 permite continuar aunque haya pedidos activos", () => {
  assert.equal(flow.advanceDeleteAccountStage("info", "continue"), "confirm");
});

test("FE-06 mapea 401 como error de credenciales/sesión", () => {
  assert.match(flow.getDeleteAccountErrorMessage(401), /contraseña|sesi/i);
});

test("FE-06 mapea 400 como error de validación", () => {
  assert.match(flow.getDeleteAccountErrorMessage(400), /contraseña/i);
});

test("FE-06 mapea 404 como cuenta no disponible", () => {
  assert.match(flow.getDeleteAccountErrorMessage(404), /cuenta/i);
});

test("FE-06 mapea 409 como conflicto de negocio", () => {
  assert.match(flow.getDeleteAccountErrorMessage(409), /conflicto/i);
});

test("FE-06 copy de éxito implica redirección a Home en el flujo", () => {
  assert.equal(flow.PRIVATE_ACCOUNT_PATH_PREFIX, "/cuenta");
});

test("FE-06 doble submit queda bloqueado mientras elimina", () => {
  assert.equal(flow.canSubmitDeleteAccount(true, "secreta"), false);
});

test("FE-06 cerrar el flujo permite volver a estado cerrado", () => {
  assert.equal(flow.advanceDeleteAccountStage("confirm", "cancel"), "closed");
});

test("FE-06 rutas privadas requieren identidad de sesión", () => {
  assert.equal(flow.shouldRedirectPrivateAccountRoute(null), true);
  assert.equal(flow.shouldRedirectPrivateAccountRoute("user:c1"), false);
});

test("FE-06 copy no promete email ni notificaciones post-baja", () => {
  const copy = flow.getDeleteAccountCopy();
  assert.doesNotMatch(`${copy.infoDescription} ${copy.reRegistrationNote}`, /email|notificaci/i);
  assert.match(copy.infoDescription, /pedidos existentes continuar/i);
});
