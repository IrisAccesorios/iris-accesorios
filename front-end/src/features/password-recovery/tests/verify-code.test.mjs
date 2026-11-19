import assert from "node:assert/strict";
import test from "node:test";
import {
  createRecoveryHarness,
  deferred,
  loadFeatureModule,
  successResponse,
  TEST_RESET_AUTHORIZATION,
  TestApiError,
  verificationSuccessResponse,
} from "./recovery-test-utils.mjs";

async function enterVerification(harness, email = "usuario@gmail.com") {
  harness.current.updateField("email", email);
  await harness.current.requestRecoveryCode();
  harness.current.pasteVerificationCode("000001");
}

function createHarness(t, overrides = {}) {
  const harness = createRecoveryHarness(overrides);
  t.after(() => harness.unmount());
  return harness;
}

test("verifyCode sends the relative POST route and exact string OTP with leading zeros", async () => {
  const calls = [];
  const controller = new AbortController();
  const service = loadFeatureModule("password-recovery.service.ts", {
    "@/lib/api-client": {
      ApiRequestError: TestApiError,
      apiRequest: async (...args) => { calls.push(args); return verificationSuccessResponse(); },
    },
  });
  const response = await service.verifyCode(" usuario@gmail.com ", "000001", controller.signal);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "/ecommerce/auth/verify-reset-code");
  assert.equal(calls[0][1].method, "POST");
  assert.equal(JSON.stringify(calls[0][1].body), JSON.stringify({ email: "usuario@gmail.com", code: "000001" }));
  assert.equal(typeof calls[0][1].body.code, "string");
  assert.equal(calls[0][1].signal, controller.signal);
  assert.equal(response.data.resetAuthorization, TEST_RESET_AUTHORIZATION);
  assert.equal(response.data.expiresIn, 600);
});

for (const code of [1, 123456, null, "12345", "1234567", "00a001", " 000001"]) {
  test(`verifyCode never coerces or sends malformed OTP ${JSON.stringify(code)}`, async () => {
    let calls = 0;
    const service = loadFeatureModule("password-recovery.service.ts", {
      "@/lib/api-client": { ApiRequestError: TestApiError, apiRequest: async () => { calls++; } },
    });
    await assert.rejects(service.verifyCode("usuario@gmail.com", code));
    assert.equal(calls, 0);
  });
}

test("successful verification preserves email, stores grant and TTL, clears OTP and stops its timer", async (t) => {
  const calls = [];
  const harness = createHarness(t, {
    verifyCode: async (...args) => { calls.push(args); return verificationSuccessResponse(); },
  });
  await enterVerification(harness);
  assert.equal(harness.current.resetAuthorization, null);
  assert.equal(harness.current.expiresIn, null);
  await harness.current.verifyRecoveryCode();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "usuario@gmail.com");
  assert.equal(calls[0][1], "000001");
  assert.equal(calls[0][2].aborted, false);
  assert.equal(harness.current.currentStep, "new-password");
  assert.equal(harness.current.values.email, "usuario@gmail.com");
  assert.equal(harness.current.resetAuthorization, TEST_RESET_AUTHORIZATION);
  assert.equal(harness.current.expiresIn, 600);
  assert.equal(harness.current.verificationError, "");
  assert.equal(harness.current.values.verificationCode, "");
  assert.equal(harness.current.recoveryMessage, "");
  assert.equal(harness.current.isVerifying, false);
  assert.equal(harness.current.countdown, 0);
  assert.equal(harness.timerCount, 0);
});

test("a pending verification stays in step two and blocks double submit without waiting for a render", async (t) => {
  const pending = deferred();
  let calls = 0;
  const harness = createHarness(t, { verifyCode: () => { calls++; return pending.promise; } });
  await enterVerification(harness);
  const submit = harness.current.verifyRecoveryCode;
  const first = submit();
  const duplicate = submit();
  assert.equal(calls, 1);
  assert.equal(harness.current.isVerifying, true);
  assert.equal(harness.current.currentStep, "verification");
  assert.equal(harness.current.resetAuthorization, null);
  assert.equal(harness.current.values.verificationCode, "000001");
  harness.current.updateVerificationDigit(5, "2");
  harness.current.pasteVerificationCode("999999");
  assert.equal(harness.current.values.verificationCode, "000001");
  assert.equal(harness.advance(1000).countdown, 59);
  pending.resolve(verificationSuccessResponse());
  await Promise.all([first, duplicate]);
  assert.equal(harness.current.currentStep, "new-password");
  assert.equal(harness.current.isVerifying, false);
});

test("incomplete code is rejected locally without making a verification request", async (t) => {
  let calls = 0;
  const harness = createHarness(t, { verifyCode: async () => { calls++; return verificationSuccessResponse(); } });
  await enterVerification(harness);
  harness.current.updateVerificationDigit(5, "");
  await harness.current.verifyRecoveryCode();
  assert.equal(calls, 0);
  assert.equal(harness.current.currentStep, "verification");
  assert.equal(harness.current.isVerifying, false);
  assert.equal(harness.current.resetAuthorization, null);
});

test("INVALID_RESET_CODE preserves all digits, displays the exact safe error and permits correction and retry", async (t) => {
  let calls = 0;
  const harness = createHarness(t, {
    verifyCode: async () => {
      if (++calls === 1) throw new TestApiError(401, "INVALID_RESET_CODE", "private account detail");
      return verificationSuccessResponse();
    },
  });
  await enterVerification(harness);
  await harness.current.verifyRecoveryCode();
  assert.equal(harness.current.currentStep, "verification");
  assert.equal(harness.current.values.email, "usuario@gmail.com");
  assert.equal(harness.current.values.verificationCode, "000001");
  assert.equal(harness.current.verificationError, "El código no es válido o ha expirado");
  assert.equal(harness.current.resetAuthorization, null);
  assert.equal(harness.current.expiresIn, null);
  assert.equal(harness.current.isVerifying, false);
  harness.current.updateVerificationDigit(5, "2");
  assert.equal(harness.current.verificationError, "");
  await harness.current.verifyRecoveryCode();
  assert.equal(calls, 2);
  assert.equal(harness.current.currentStep, "new-password");
});

for (const [status, code, expected] of [
  [400, "VALIDATION_ERROR", "Revisa el correo y el código e inténtalo de nuevo."],
  [429, "RESET_RATE_LIMITED", "Demasiadas solicitudes, inténtalo más tarde"],
  [503, "RESET_NOT_CONFIGURED", "recuperación temporalmente indisponible"],
  [0, null, "No se pudo conectar con el servidor. Inténtalo de nuevo."],
  [500, null, "No se pudo completar la solicitud. Inténtalo de nuevo."],
]) {
  test(`verification ${status} preserves email, OTP and cooldown and allows retry`, async (t) => {
    let calls = 0;
    const harness = createHarness(t, {
      verifyCode: async () => {
        if (++calls === 1) throw new TestApiError(status, code, "private detail");
        return verificationSuccessResponse();
      },
    });
    await enterVerification(harness);
    harness.advance(1000);
    await harness.current.verifyRecoveryCode();
    assert.equal(harness.current.currentStep, "verification");
    assert.equal(harness.current.values.email, "usuario@gmail.com");
    assert.equal(harness.current.values.verificationCode, "000001");
    assert.equal(harness.current.verificationError, expected);
    assert.equal(harness.current.isVerifying, false);
    assert.equal(harness.current.resetAuthorization, null);
    assert.equal(harness.current.countdown, 59);
    assert.equal(harness.timerCount, 1);
    await harness.current.verifyRecoveryCode();
    assert.equal(calls, 2);
    assert.equal(harness.current.currentStep, "new-password");
  });
}

const goodData = verificationSuccessResponse().data;
for (const [label, response] of [
  ["null", null], ["empty body", {}],
  ["false success", { success: false, data: goodData }],
  ["nonboolean success", { success: "true", data: goodData }],
  ["missing data", { success: true }],
  ["missing authorization", { success: true, data: { expiresIn: 600 } }],
  ["empty authorization", { success: true, data: { ...goodData, resetAuthorization: "" } }],
  ["malformed authorization", { success: true, data: { ...goodData, resetAuthorization: "!".repeat(43) } }],
  ["short authorization", { success: true, data: { ...goodData, resetAuthorization: "a".repeat(42) } }],
  ["missing expiry", { success: true, data: { resetAuthorization: TEST_RESET_AUTHORIZATION } }],
  ["string expiry", { success: true, data: { ...goodData, expiresIn: "600" } }],
  ["zero expiry", { success: true, data: { ...goodData, expiresIn: 0 } }],
  ["negative expiry", { success: true, data: { ...goodData, expiresIn: -1 } }],
  ["fractional expiry", { success: true, data: { ...goodData, expiresIn: 1.5 } }],
  ["infinite expiry", { success: true, data: { ...goodData, expiresIn: Infinity } }],
]) {
  test(`a successful HTTP response with ${label} cannot authorize step three`, async (t) => {
    const service = loadFeatureModule("password-recovery.service.ts", {
      "@/lib/api-client": {
        ApiRequestError: TestApiError,
        apiRequest: async (path) => path === "/ecommerce/auth/verify-reset-code" ? response : successResponse(),
      },
    });
    const harness = createHarness(t, service);
    await enterVerification(harness);
    await harness.current.verifyRecoveryCode();
    assert.equal(harness.current.currentStep, "verification");
    assert.equal(harness.current.values.verificationCode, "000001");
    assert.equal(harness.current.resetAuthorization, null);
    assert.equal(harness.current.expiresIn, null);
    assert.equal(harness.current.isVerifying, false);
    assert.ok(harness.current.verificationError.length > 0);
  });
}

for (const action of ["changeEmail", "previousStep", "restart"]) {
  test(`${action} removes an authorization issued by a previous verification`, async (t) => {
    const harness = createHarness(t);
    await enterVerification(harness);
    await harness.current.verifyRecoveryCode();
    assert.equal(harness.current.resetAuthorization, TEST_RESET_AUTHORIZATION);
    harness.current[action]();
    assert.equal(harness.current.resetAuthorization, null);
    assert.equal(harness.current.expiresIn, null);
    assert.equal(harness.current.values.verificationCode, "");
    assert.equal(harness.timerCount, 0);
    if (action !== "previousStep") assert.equal(harness.current.values.email, "");
  });
}

for (const action of ["changeEmail", "previousStep"]) {
  test(`a late verification response cannot advance after ${action}`, async (t) => {
    const pending = deferred();
    let signal;
    const harness = createHarness(t, { verifyCode: (_email, _code, currentSignal) => { signal = currentSignal; return pending.promise; } });
    await enterVerification(harness);
    const verification = harness.current.verifyRecoveryCode();
    harness.current[action]();
    assert.equal(signal.aborted, true);
    pending.resolve(verificationSuccessResponse());
    await verification;
    assert.equal(harness.current.currentStep, "identification");
    assert.equal(harness.current.resetAuthorization, null);
    assert.equal(harness.current.expiresIn, null);
    assert.equal(harness.current.isVerifying, false);
    assert.equal(harness.current.values.verificationCode, "");
    assert.equal(harness.timerCount, 0);
  });
}

test("an old verification cannot authorize a new email or clear the newer verification loading state", async (t) => {
  const old = deferred();
  const recent = deferred();
  const harness = createHarness(t, { verifyCode: (email) => email === "usuario@gmail.com" ? old.promise : recent.promise });
  await enterVerification(harness);
  const first = harness.current.verifyRecoveryCode();
  harness.current.changeEmail();
  await enterVerification(harness, "otro@gmail.com");
  const second = harness.current.verifyRecoveryCode();
  old.resolve(verificationSuccessResponse());
  await first;
  assert.equal(harness.current.values.email, "otro@gmail.com");
  assert.equal(harness.current.currentStep, "verification");
  assert.equal(harness.current.isVerifying, true);
  assert.equal(harness.current.resetAuthorization, null);
  recent.resolve({ success: true, data: { resetAuthorization: "b".repeat(43), expiresIn: 600 } });
  await second;
  assert.equal(harness.current.currentStep, "new-password");
  assert.equal(harness.current.resetAuthorization, "b".repeat(43));
});

test("resend and verification cannot race, and a rejected verification permits resend at zero", async (t) => {
  const pending = deferred();
  let resendCalls = 0;
  const harness = createHarness(t, {
    verifyCode: () => pending.promise,
    resendCode: async () => { resendCalls++; return successResponse(); },
  });
  await enterVerification(harness);
  harness.advance(60000);
  const verification = harness.current.verifyRecoveryCode();
  await harness.current.resendRecoveryCode();
  assert.equal(resendCalls, 0);
  pending.reject(new TestApiError(401, "INVALID_RESET_CODE"));
  await verification;
  await harness.current.resendRecoveryCode();
  assert.equal(resendCalls, 1);
  assert.equal(harness.current.values.verificationCode, "");
  assert.equal(harness.current.verificationError, "");
  assert.equal(harness.current.countdown, 60);
  assert.equal(harness.current.resetAuthorization, null);
});

test("verification does not submit while a resend is pending", async (t) => {
  const pending = deferred();
  let verifyCalls = 0;
  const harness = createHarness(t, {
    resendCode: () => pending.promise,
    verifyCode: async () => { verifyCalls++; return verificationSuccessResponse(); },
  });
  await enterVerification(harness);
  harness.advance(60000);
  const resend = harness.current.resendRecoveryCode();
  await harness.current.verifyRecoveryCode();
  assert.equal(verifyCalls, 0);
  pending.resolve(successResponse());
  await resend;
});

test("a verification attempt replaces a stale resend error with one OTP error", async (t) => {
  const harness = createHarness(t, {
    resendCode: async () => { throw new TestApiError(0); },
    verifyCode: async () => { throw new TestApiError(401, "INVALID_RESET_CODE"); },
  });
  await enterVerification(harness);
  harness.advance(60000);
  await harness.current.resendRecoveryCode();
  assert.ok(harness.current.resendError.length > 0);
  await harness.current.verifyRecoveryCode();
  assert.equal(harness.current.resendError, "");
  assert.equal(harness.current.verificationError, "El código no es válido o ha expirado");
  assert.equal(harness.current.values.verificationCode, "000001");
});

test("unmount aborts verification and a late result causes no updates; a new flow has no authorization", async () => {
  const pending = deferred();
  let signal;
  const harness = createRecoveryHarness({ verifyCode: (_email, _code, currentSignal) => { signal = currentSignal; return pending.promise; } });
  await enterVerification(harness);
  const verification = harness.current.verifyRecoveryCode();
  harness.unmount();
  assert.equal(signal.aborted, true);
  pending.resolve(verificationSuccessResponse());
  await verification;
  assert.equal(harness.timerCount, 0);
  assert.equal(harness.updatesAfterUnmount, 0);
  const newFlow = createRecoveryHarness();
  assert.equal(newFlow.current.resetAuthorization, null);
  assert.equal(newFlow.current.expiresIn, null);
  newFlow.unmount();
});
