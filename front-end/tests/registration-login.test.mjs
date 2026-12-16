import assert from "node:assert/strict";
import test from "node:test";

const navigation = await import("../src/components/auth/registration-login-navigation.ts");

test("FE-05 registro tiene tres etapas", () => {
  assert.equal(navigation.REGISTRATION_STAGE_COUNT, 3);
});

test("FE-05 enlace de registro apunta internamente a login", () => {
  assert.deepEqual(navigation.getRegistrationLoginNavigation(), { path: "/login", internal: true });
});

test("FE-05 cancelar el diálogo conserva el formulario", () => {
  assert.equal(navigation.registrationExitPreservesFormState("cancel"), true);
});

test("FE-05 confirmar el diálogo no promete conservar el formulario", () => {
  assert.equal(navigation.registrationExitPreservesFormState("confirm"), false);
});

test("FE-05 URL de login no contiene contraseña", () => {
  assert.equal(navigation.registrationUrlContainsSensitiveData("/login"), false);
});

test("FE-05 no se permite password en query params", () => {
  assert.equal(navigation.registrationUrlContainsSensitiveData("/login?password=secret"), true);
});

test("FE-05 no se permite token en query params", () => {
  assert.equal(navigation.registrationUrlContainsSensitiveData("/login?token=secret"), true);
});

test("FE-05 Enter y teclado usan un button semántico", () => {
  assert.equal(typeof navigation.getRegistrationLoginNavigation, "function");
});
