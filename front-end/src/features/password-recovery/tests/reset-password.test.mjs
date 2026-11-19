import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createRecoveryHarness,
  deferred,
  loadFeatureModule,
  resetSuccessResponse,
  successResponse,
  TEST_RESET_AUTHORIZATION,
  TestApiError,
  verificationSuccessResponse,
} from "./recovery-test-utils.mjs";

const password = " Password1! ";
const recoveryHook = loadFeatureModule("hooks/usePasswordRecovery.ts");

function createHarness(t, overrides = {}) {
  const harness = createRecoveryHarness(overrides);
  t.after(() => harness.unmount());
  return harness;
}

async function enterNewPassword(harness) {
  harness.current.updateField("email", "usuario@gmail.com");
  await harness.current.requestRecoveryCode();
  harness.current.pasteVerificationCode("000001");
  await harness.current.verifyRecoveryCode();
  harness.current.updateField("newPassword", password);
  harness.current.updateField("confirmPassword", password);
}

function renderPage(flow) {
  const Page = loadFeatureModule("components/PasswordRecoveryPage.tsx", {
    "@/features/password-recovery/hooks/usePasswordRecovery": { ...recoveryHook, usePasswordRecovery: () => flow },
  }).default;
  return renderToStaticMarkup(React.createElement(Page));
}

test("resetPassword posts the exact relative route and body without trimming either password", async () => {
  const calls = [];
  const controller = new AbortController();
  const service = loadFeatureModule("password-recovery.service.ts", {
    "@/lib/api-client": {
      ApiRequestError: TestApiError,
      apiRequest: async (...args) => { calls.push(args); return resetSuccessResponse(); },
    },
  });
  const response = await service.resetPassword(TEST_RESET_AUTHORIZATION, password, password, controller.signal);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "/ecommerce/auth/reset-password");
  assert.equal(calls[0][1].method, "POST");
  assert.equal(JSON.stringify(calls[0][1].body), JSON.stringify({ resetAuthorization: TEST_RESET_AUTHORIZATION, newPassword: password, confirmPassword: password }));
  assert.equal(calls[0][1].signal, controller.signal);
  assert.equal(response.success, true);
  assert.equal(response.data.message, "Contraseña actualizada. Inicia sesión nuevamente.");
});

for (const grant of [null, undefined, "", "not-a-grant"]) {
  test(`the service refuses missing or malformed authorization ${JSON.stringify(grant)}`, async () => {
    let calls = 0;
    const service = loadFeatureModule("password-recovery.service.ts", {
      "@/lib/api-client": { ApiRequestError: TestApiError, apiRequest: async () => { calls++; } },
    });
    await assert.rejects(service.resetPassword(grant, password, password));
    assert.equal(calls, 0);
  });
}

test("missing authorization disables a valid form and cannot submit a reset", async (t) => {
  let calls = 0;
  const harness = createHarness(t, {
    verifyCode: async () => ({ success: true, data: { resetAuthorization: null, expiresIn: 600 } }),
    resetPassword: async () => { calls++; return resetSuccessResponse(); },
  });
  await enterNewPassword(harness);
  assert.equal(harness.current.canUpdatePassword, false);
  await harness.current.updatePassword();
  assert.equal(calls, 0);
  assert.equal(harness.current.currentStep, "identification");
  assert.equal(harness.current.values.email, "usuario@gmail.com");
  assert.equal(harness.current.values.newPassword, "");
  assert.equal(harness.current.resetAuthorization, null);
  assert.equal(harness.current.isSuccessModalOpen, false);
});

for (const [newPassword, confirmPassword] of [
  ["", ""], ["Aa1!aaa", "Aa1!aaa"], ["password1!", "password1!"],
  ["PASSWORD1!", "PASSWORD1!"], ["Password!", "Password!"], ["Password1", "Password1"],
  ["Aa1!" + "x".repeat(97), "Aa1!" + "x".repeat(97)],
  [" Password1! ", "Password1!"], ["Password1!", "password1!"],
]) {
  test(`invalid password fields cannot call resetPassword: ${JSON.stringify([newPassword, confirmPassword])}`, async (t) => {
    let calls = 0;
    const harness = createHarness(t, { resetPassword: async () => { calls++; return resetSuccessResponse(); } });
    await enterNewPassword(harness);
    harness.current.updateField("newPassword", newPassword);
    harness.current.updateField("confirmPassword", confirmPassword);
    assert.equal(harness.current.canUpdatePassword, false);
    await harness.current.updatePassword();
    assert.equal(calls, 0);
    assert.equal(harness.current.isSuccessModalOpen, false);
    assert.equal(harness.current.resetAuthorization, TEST_RESET_AUTHORIZATION);
  });
}

test("pending reset uses the FE-06 authorization once and does not show success before the response", async (t) => {
  const pending = deferred();
  const calls = [];
  const harness = createHarness(t, { resetPassword: (...args) => { calls.push(args); return pending.promise; } });
  await enterNewPassword(harness);
  assert.doesNotMatch(renderPage(harness.current), /<dialog/);
  const submit = harness.current.updatePassword;
  const first = submit();
  const duplicate = submit();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 3), [TEST_RESET_AUTHORIZATION, password, password]);
  assert.equal(harness.current.isResetting, true);
  assert.equal(harness.current.canUpdatePassword, false);
  assert.equal(harness.current.isSuccessModalOpen, false);
  assert.equal(harness.current.isRecoveryComplete, false);
  assert.equal(harness.timerCount, 0);
  assert.doesNotMatch(renderPage(harness.current), /<dialog/);
  harness.current.updateField("newPassword", "Unexpected1!");
  assert.equal(harness.current.values.newPassword, password);
  pending.resolve(resetSuccessResponse());
  await Promise.all([first, duplicate]);
  assert.equal(harness.current.isResetting, false);
  assert.equal(harness.current.values.newPassword, "");
  assert.equal(harness.current.values.confirmPassword, "");
  assert.equal(harness.current.resetAuthorization, null);
  assert.equal(harness.current.expiresIn, null);
  assert.equal(harness.current.resetError, "");
  assert.equal(harness.current.confirmationError, "");
  assert.equal(harness.current.isSuccessModalOpen, true);
  assert.equal(harness.current.isRecoveryComplete, true);
  assert.equal(harness.timerCount, 1);
  assert.match(renderPage(harness.current), /<dialog[\s\S]*¡Contraseña actualizada con éxito!/);
  await submit();
  assert.equal(calls.length, 1);
});

test("success redirects exactly once to login after 3000 ms and never at 2999 ms", async (t) => {
  const harness = createHarness(t);
  await enterNewPassword(harness);
  await harness.current.updatePassword();
  assert.deepEqual(harness.redirects, []);
  harness.flush();
  harness.flush();
  assert.equal(harness.timerCount, 1);
  harness.advance(2999);
  assert.deepEqual(harness.redirects, []);
  harness.advance(1);
  assert.deepEqual(harness.redirects, ["/login"]);
  assert.equal(harness.timerCount, 0);
  harness.advance(10000);
  assert.deepEqual(harness.redirects, ["/login"]);
});

test("closing the success modal rerenders without restarting or cancelling the login timeout", async (t) => {
  const harness = createHarness(t);
  await enterNewPassword(harness);
  await harness.current.updatePassword();
  harness.advance(2000);
  harness.current.closeSuccessModal();
  assert.equal(harness.current.isSuccessModalOpen, false);
  assert.equal(harness.current.isRecoveryComplete, true);
  assert.equal(harness.timerCount, 1);
  harness.advance(999);
  assert.deepEqual(harness.redirects, []);
  harness.advance(1);
  assert.deepEqual(harness.redirects, ["/login"]);
});

test("unmount after success clears the timeout and never redirects later", async () => {
  const harness = createRecoveryHarness();
  await enterNewPassword(harness);
  await harness.current.updatePassword();
  assert.equal(harness.timerCount, 1);
  harness.unmount();
  assert.equal(harness.timerCount, 0);
  harness.advance(10000);
  assert.deepEqual(harness.redirects, []);
  assert.equal(harness.updatesAfterUnmount, 0);
});

test("PASSWORD_CONFIRMATION_MISMATCH marks confirmation and preserves both fields and authorization for retry", async (t) => {
  let calls = 0;
  const harness = createHarness(t, {
    resetPassword: async () => {
      if (++calls === 1) throw new TestApiError(400, "PASSWORD_CONFIRMATION_MISMATCH", "private detail");
      return resetSuccessResponse();
    },
  });
  await enterNewPassword(harness);
  await harness.current.updatePassword();
  assert.equal(harness.current.currentStep, "new-password");
  assert.equal(harness.current.values.newPassword, password);
  assert.equal(harness.current.values.confirmPassword, password);
  assert.equal(harness.current.resetAuthorization, TEST_RESET_AUTHORIZATION);
  assert.equal(harness.current.confirmationError, "Las contraseñas no coinciden.");
  assert.equal(harness.current.resetError, "");
  assert.equal(harness.current.isSuccessModalOpen, false);
  harness.current.updateField("confirmPassword", password);
  assert.equal(harness.current.confirmationError, "");
  await harness.current.updatePassword();
  assert.equal(calls, 2);
  assert.equal(harness.current.isSuccessModalOpen, true);
});

test("INVALID_RESET_AUTHORIZATION clears secrets, preserves email and offers a new code without reusing the rejected grant", async (t) => {
  let calls = 0;
  const harness = createHarness(t, { resetPassword: async () => { calls++; throw new TestApiError(401, "INVALID_RESET_AUTHORIZATION"); } });
  await enterNewPassword(harness);
  const submit = harness.current.updatePassword;
  await submit();
  assert.equal(harness.current.currentStep, "identification");
  assert.equal(harness.current.values.email, "usuario@gmail.com");
  assert.equal(harness.current.values.newPassword, "");
  assert.equal(harness.current.values.confirmPassword, "");
  assert.equal(harness.current.resetAuthorization, null);
  assert.equal(harness.current.expiresIn, null);
  assert.equal(harness.current.isResetting, false);
  assert.equal(harness.current.isSuccessModalOpen, false);
  assert.match(harness.current.requestError, /Solicita un nuevo código/);
  assert.equal(harness.timerCount, 0);
  await submit();
  assert.equal(calls, 1);
  await harness.current.requestRecoveryCode();
  assert.equal(harness.current.currentStep, "verification");
  assert.equal(harness.current.resetAuthorization, null);
});

for (const [status, code, message] of [
  [400, "VALIDATION_ERROR", "Revisa los datos y los requisitos de la nueva contraseña."],
  [429, "RESET_RATE_LIMITED", "Demasiadas solicitudes, inténtalo más tarde"],
  [503, "RESET_NOT_CONFIGURED", "recuperación temporalmente indisponible"],
  [0, null, "No se pudo conectar con el servidor. Inténtalo de nuevo."],
  [500, null, "No se pudo completar la solicitud. Inténtalo de nuevo."],
]) {
  test(`reset error ${status} preserves the form and grant and permits retry without showing success`, async (t) => {
    let calls = 0;
    const harness = createHarness(t, {
      resetPassword: async () => {
        if (++calls === 1) throw new TestApiError(status, code, "private detail");
        return resetSuccessResponse();
      },
    });
    await enterNewPassword(harness);
    await harness.current.updatePassword();
    assert.equal(harness.current.currentStep, "new-password");
    assert.equal(harness.current.values.newPassword, password);
    assert.equal(harness.current.values.confirmPassword, password);
    assert.equal(harness.current.resetAuthorization, TEST_RESET_AUTHORIZATION);
    assert.equal(harness.current.expiresIn, 600);
    assert.equal(harness.current.resetError, message);
    assert.equal(harness.current.isResetting, false);
    assert.equal(harness.current.canUpdatePassword, true);
    assert.equal(harness.current.isSuccessModalOpen, false);
    assert.equal(harness.timerCount, 0);
    await harness.current.updatePassword();
    assert.equal(calls, 2);
    assert.equal(harness.current.isSuccessModalOpen, true);
  });
}

for (const [label, response] of [
  ["null", null], ["empty response", {}], ["false success", { success: false, data: { message: "ok" } }],
  ["nonboolean success", { success: "true", data: { message: "ok" } }],
  ["missing data", { success: true }], ["missing message", { success: true, data: {} }],
  ["empty message", { success: true, data: { message: " " } }],
  ["nonstring message", { success: true, data: { message: 1 } }],
]) {
  test(`a 2xx reset response with ${label} cannot open the success modal`, async (t) => {
    const service = loadFeatureModule("password-recovery.service.ts", {
      "@/lib/api-client": {
        ApiRequestError: TestApiError,
        apiRequest: async (path) => {
          if (path === "/ecommerce/auth/reset-password") return response;
          if (path === "/ecommerce/auth/verify-reset-code") return verificationSuccessResponse();
          return successResponse();
        },
      },
    });
    const harness = createHarness(t, service);
    await enterNewPassword(harness);
    await harness.current.updatePassword();
    assert.equal(harness.current.isSuccessModalOpen, false);
    assert.equal(harness.current.isRecoveryComplete, false);
    assert.equal(harness.current.values.newPassword, password);
    assert.equal(harness.current.resetAuthorization, TEST_RESET_AUTHORIZATION);
    assert.equal(harness.timerCount, 0);
    assert.ok(harness.current.resetError.length > 0);
  });
}

for (const action of ["changeEmail", "previousStep", "restart"]) {
  test(`${action} aborts a pending reset and a late success cannot open a modal or redirect`, async (t) => {
    const pending = deferred();
    let signal;
    const harness = createHarness(t, { resetPassword: (_grant, _password, _confirmation, currentSignal) => { signal = currentSignal; return pending.promise; } });
    await enterNewPassword(harness);
    const reset = harness.current.updatePassword();
    harness.current[action]();
    assert.equal(signal.aborted, true);
    pending.resolve(resetSuccessResponse());
    await reset;
    assert.equal(harness.current.resetAuthorization, null);
    assert.equal(harness.current.expiresIn, null);
    assert.equal(harness.current.values.newPassword, "");
    assert.equal(harness.current.values.confirmPassword, "");
    assert.equal(harness.current.isSuccessModalOpen, false);
    assert.equal(harness.current.isResetting, false);
    assert.equal(harness.timerCount, 0);
    harness.advance(5000);
    assert.deepEqual(harness.redirects, []);
  });
}

test("restarting after success cancels the redirect and clears completion", async (t) => {
  const harness = createHarness(t);
  await enterNewPassword(harness);
  await harness.current.updatePassword();
  harness.current.restart();
  assert.equal(harness.current.isRecoveryComplete, false);
  assert.equal(harness.current.isSuccessModalOpen, false);
  assert.equal(harness.timerCount, 0);
  harness.advance(5000);
  assert.deepEqual(harness.redirects, []);
});

test("unmount aborts a pending reset and ignores its late response", async () => {
  const pending = deferred();
  let signal;
  const harness = createRecoveryHarness({ resetPassword: (_grant, _password, _confirmation, currentSignal) => { signal = currentSignal; return pending.promise; } });
  await enterNewPassword(harness);
  const reset = harness.current.updatePassword();
  harness.unmount();
  assert.equal(signal.aborted, true);
  pending.resolve(resetSuccessResponse());
  await reset;
  assert.equal(harness.updatesAfterUnmount, 0);
  assert.equal(harness.timerCount, 0);
  assert.deepEqual(harness.redirects, []);
});
