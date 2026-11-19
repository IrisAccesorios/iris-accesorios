import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GENERIC_MESSAGE, TestApiError, createRecoveryHarness, deferred,
  loadFeatureModule, loadSourceModule, successResponse,
} from "./recovery-test-utils.mjs";

async function identify(harness, email = " usuario@gmail.com ") {
  harness.current.updateField("email", email);
  await harness.current.requestRecoveryCode();
  return harness.current;
}

test("request and resend use the same relative POST endpoint and normalized body", async () => {
  const calls = [];
  const service = loadFeatureModule("password-recovery.service.ts", {
    "@/lib/api-client": {
      ApiRequestError: TestApiError,
      apiRequest: async (path, options) => { calls.push({ path, options }); return successResponse(); },
    },
  });
  const controller = new AbortController();
  await service.requestCode(" usuario@gmail.com ", controller.signal);
  await service.resendCode(" usuario@gmail.com ");
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.path, "/ecommerce/auth/forgot-password");
    assert.equal(call.options.method, "POST");
    assert.equal(call.options.body.email, "usuario@gmail.com");
    assert.equal(Object.keys(call.options.body).length, 1);
  }
  assert.equal(calls[0].options.signal, controller.signal);
});

test("successful request stores the generic message, advances and starts at 60", async (t) => {
  const calls = [];
  const harness = createRecoveryHarness({ requestCode: async (email) => { calls.push(email); return successResponse(); } });
  t.after(() => harness.unmount());
  const flow = await identify(harness);
  assert.deepEqual(calls, ["usuario@gmail.com"]);
  assert.equal(flow.values.email, "usuario@gmail.com");
  assert.equal(flow.currentStep, "verification");
  assert.equal(flow.recoveryMessage, GENERIC_MESSAGE);
  assert.equal(flow.countdown, 60);
  assert.equal(flow.requestLoading, false);
  assert.equal(harness.timerCount, 1);
});

test("countdown ticks to zero and keeps only one timer", async (t) => {
  const harness = createRecoveryHarness();
  t.after(() => harness.unmount());
  await identify(harness);
  assert.equal(harness.advance(1000).countdown, 59);
  harness.current.updateVerificationDigit(0, "0");
  harness.flush();
  assert.equal(harness.timerCount, 1);
  assert.equal(harness.advance(58000).countdown, 1);
  assert.equal(harness.advance(1000).countdown, 0);
  assert.equal(harness.timerCount, 0);
  assert.equal(harness.advance(10000).countdown, 0);
});

test("resend is blocked before zero, then succeeds, clears OTP and restarts at 60", async (t) => {
  const calls = [];
  const harness = createRecoveryHarness({ resendCode: async (email) => { calls.push(email); return successResponse(); } });
  t.after(() => harness.unmount());
  await identify(harness);
  harness.current.pasteVerificationCode("012345");
  await harness.current.resendRecoveryCode();
  assert.equal(calls.length, 0);
  assert.equal(harness.advance(60000).countdown, 0);
  await harness.current.resendRecoveryCode();
  assert.deepEqual(calls, ["usuario@gmail.com"]);
  assert.equal(harness.current.countdown, 60);
  assert.equal(harness.current.values.email, "usuario@gmail.com");
  assert.equal(harness.current.values.verificationCode, "");
  assert.ok(harness.current.verificationDigits.every((digit) => digit === ""));
  assert.equal(harness.current.resendLoading, false);
  assert.equal(harness.current.recoveryMessage, GENERIC_MESSAGE);
  assert.equal(harness.timerCount, 1);
});

for (const [status, code, expected] of [
  [400, "VALIDATION_ERROR", "Revisa el correo e inténtalo de nuevo."],
  [429, "RESET_RATE_LIMITED", "Demasiadas solicitudes, inténtalo más tarde"],
  [503, "RESET_NOT_CONFIGURED", "recuperación temporalmente indisponible"],
  [0, null, "No se pudo conectar con el servidor. Inténtalo de nuevo."],
  [500, null, "No se pudo completar la solicitud. Inténtalo de nuevo."],
]) {
  test(`request ${status} preserves email and permits a manual retry without leaking details`, async (t) => {
    let attempts = 0;
    const harness = createRecoveryHarness({ requestCode: async () => {
      if (++attempts === 1) throw new TestApiError(status, code, "correo no existe");
      return successResponse();
    } });
    t.after(() => harness.unmount());
    await identify(harness);
    assert.equal(harness.current.currentStep, "identification");
    assert.equal(harness.current.values.email, "usuario@gmail.com");
    assert.equal(harness.current.requestError, expected);
    assert.equal(harness.current.requestLoading, false);
    assert.equal(harness.current.countdown, 0);
    assert.equal(harness.timerCount, 0);
    await harness.current.requestRecoveryCode();
    assert.equal(attempts, 2);
    assert.equal(harness.current.currentStep, "verification");
  });
}

for (const status of [0, 429, 503, 500]) {
  test(`resend ${status} retains email, OTP and verification, then permits retry`, async (t) => {
    let attempts = 0;
    const harness = createRecoveryHarness({ resendCode: async () => {
      if (++attempts === 1) throw new TestApiError(status);
      return successResponse();
    } });
    t.after(() => harness.unmount());
    await identify(harness);
    harness.advance(60000);
    harness.current.pasteVerificationCode("012345");
    await harness.current.resendRecoveryCode();
    assert.equal(harness.current.currentStep, "verification");
    assert.equal(harness.current.values.email, "usuario@gmail.com");
    assert.equal(harness.current.values.verificationCode, "012345");
    assert.equal(harness.current.countdown, 0);
    assert.equal(harness.current.resendLoading, false);
    assert.ok(harness.current.resendError.length > 0);
    await harness.current.resendRecoveryCode();
    assert.equal(attempts, 2);
    assert.equal(harness.current.countdown, 60);
    assert.equal(harness.current.values.verificationCode, "");
  });
}

test("pending initial request is locked synchronously against double submission", async (t) => {
  const pending = deferred();
  let calls = 0;
  const harness = createRecoveryHarness({ requestCode: () => { calls++; return pending.promise; } });
  t.after(() => harness.unmount());
  harness.current.updateField("email", "usuario@gmail.com");
  const first = harness.current.requestRecoveryCode();
  assert.equal(harness.current.requestLoading, true);
  await harness.current.requestRecoveryCode();
  assert.equal(calls, 1);
  pending.resolve(successResponse());
  await first;
  assert.equal(harness.current.requestLoading, false);
});

test("pending resend cannot be submitted twice", async (t) => {
  const pending = deferred();
  let calls = 0;
  const harness = createRecoveryHarness({ resendCode: () => { calls++; return pending.promise; } });
  t.after(() => harness.unmount());
  await identify(harness);
  harness.advance(60000);
  const first = harness.current.resendRecoveryCode();
  assert.equal(harness.current.resendLoading, true);
  await harness.current.resendRecoveryCode();
  assert.equal(calls, 1);
  pending.resolve(successResponse());
  await first;
  assert.equal(harness.current.countdown, 60);
});

test("changing email stops the timer and empties the recovery state", async (t) => {
  const harness = createRecoveryHarness();
  t.after(() => harness.unmount());
  await identify(harness);
  harness.current.changeEmail();
  assert.equal(harness.current.currentStep, "identification");
  assert.equal(harness.current.values.email, "");
  assert.equal(harness.current.countdown, 0);
  assert.equal(harness.timerCount, 0);
  harness.advance(60000);
  assert.equal(harness.current.countdown, 0);
});

test("leaving Verification in either direction cleans its timer", async (t) => {
  const harness = createRecoveryHarness();
  t.after(() => harness.unmount());
  await identify(harness);
  harness.current.previousStep();
  assert.equal(harness.current.currentStep, "identification");
  assert.equal(harness.current.countdown, 0);
  assert.equal(harness.timerCount, 0);
  await harness.current.requestRecoveryCode();
  harness.current.pasteVerificationCode("012345");
  await harness.current.nextStep();
  assert.equal(harness.current.currentStep, "new-password");
  assert.equal(harness.current.countdown, 0);
  assert.equal(harness.timerCount, 0);
});

test("an old response cannot restore an email or clear a newer request's loading", async (t) => {
  const old = deferred();
  const recent = deferred();
  const signals = [];
  const harness = createRecoveryHarness({ requestCode: (email, signal) => {
    signals.push(signal);
    return email === "old@gmail.com" ? old.promise : recent.promise;
  } });
  t.after(() => harness.unmount());
  harness.current.updateField("email", "old@gmail.com");
  const first = harness.current.requestRecoveryCode();
  harness.current.changeEmail();
  assert.equal(signals[0].aborted, true);
  harness.current.updateField("email", "new@gmail.com");
  const second = harness.current.requestRecoveryCode();
  old.resolve(successResponse());
  await first;
  assert.equal(harness.current.currentStep, "identification");
  assert.equal(harness.current.requestLoading, true);
  assert.equal(harness.current.values.email, "new@gmail.com");
  recent.resolve(successResponse());
  await second;
  assert.equal(harness.current.currentStep, "verification");
  assert.equal(harness.current.requestLoading, false);
});

test("pending resend is aborted and ignored when leaving the step", async (t) => {
  const pending = deferred();
  let signal;
  const harness = createRecoveryHarness({ resendCode: (_email, currentSignal) => { signal = currentSignal; return pending.promise; } });
  t.after(() => harness.unmount());
  await identify(harness);
  harness.advance(60000);
  const resend = harness.current.resendRecoveryCode();
  harness.current.previousStep();
  assert.equal(signal.aborted, true);
  pending.resolve(successResponse());
  await resend;
  assert.equal(harness.current.currentStep, "identification");
  assert.equal(harness.current.countdown, 0);
  assert.equal(harness.timerCount, 0);
});

test("unmount clears timers and prevents updates from pending responses", async () => {
  const pending = deferred();
  let signal;
  const harness = createRecoveryHarness({ resendCode: (_email, currentSignal) => { signal = currentSignal; return pending.promise; } });
  await identify(harness);
  assert.equal(harness.timerCount, 1);
  harness.advance(60000);
  const resend = harness.current.resendRecoveryCode();
  harness.unmount();
  assert.equal(signal.aborted, true);
  pending.reject(new TestApiError(0));
  await resend;
  assert.equal(harness.timerCount, 0);
  assert.equal(harness.updatesAfterUnmount, 0);
  const withTimer = createRecoveryHarness();
  await identify(withTimer);
  withTimer.unmount();
  assert.equal(withTimer.timerCount, 0);
});

test("identification has a real disabled submit while requesting", () => {
  const Step = loadFeatureModule("components/IdentificationStep.tsx").default;
  const html = renderToStaticMarkup(React.createElement(Step, {
    email: "usuario@gmail.com", emailError: "", loading: true, requestError: "",
    onEmailChange: () => {}, onSubmit: () => {},
  }));
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /<button[^>]*type="submit"[^>]*disabled=""/);
});

test("resend markup is disabled during cooldown or loading and enabled at zero", () => {
  const Step = loadFeatureModule("components/VerificationStep.tsx").default;
  const base = {
    email: "usuario@gmail.com", message: GENERIC_MESSAGE, digits: Array(6).fill(""),
    error: "", canVerify: false, isVerifying: false, resendError: "", onDigitChange: () => null, onCodePaste: () => null,
    onChangeEmail: () => {}, onBack: () => {}, onSubmit: () => {}, onResend: () => {},
  };
  for (const [countdown, resendLoading, disabled, label] of [[60, false, true, "Reenviar código en 60 s"], [1, false, true, "Reenviar código en 1 s"], [0, true, true, "Reenviando código..."], [0, false, false, "Reenviar código"]]) {
    const html = renderToStaticMarkup(React.createElement(Step, { ...base, countdown, resendLoading }));
    const button = [...html.matchAll(/<button\b[^>]*>[^<]*<\/button>/g)].map((match) => match[0]).find((value) => value.includes(label));
    assert.ok(button);
    assert.equal(button.includes('disabled=""'), disabled);
    assert.ok(html.includes(GENERIC_MESSAGE));
  }
});

function clientFixture(fetchMock) {
  let token = "old-token";
  return loadSourceModule(new URL("../../../lib/api-client.ts", import.meta.url), {
    "@/config/api": { API_BASE_URL: "https://store.test/api/v1" },
    "@/lib/auth-session": {
      AUTH_SESSION_CHANGED_EVENT: "session", readAccessToken: () => token,
      clearAuthSession: () => { token = ""; },
      saveRefreshedAccessToken: (value) => { token = value; return true; },
    },
  }, { fetch: fetchMock, window: { addEventListener() {}, removeEventListener() {} } });
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("public recovery never triggers session refresh even if 401 reports TOKEN_EXPIRED", async () => {
  const calls = [];
  const client = clientFixture(async (url) => { calls.push(url); return json({ error: { code: "TOKEN_EXPIRED", message: "expired" } }, 401); });
  await assert.rejects(client.apiRequest("/ecommerce/auth/forgot-password", { method: "POST", headers: { Authorization: "Bearer old-token" } }), (error) => error.status === 401);
  assert.deepEqual(calls, ["https://store.test/api/v1/ecommerce/auth/forgot-password"]);
});

for (const code of ["INVALID_RESET_CODE", "TOKEN_EXPIRED"]) {
  test(`public OTP verification never refreshes the session for 401 ${code}`, async () => {
    const calls = [];
    const client = clientFixture(async (url) => {
      calls.push(url);
      return json({ success: false, error: { code, message: "private detail" } }, 401);
    });
    await assert.rejects(client.apiRequest("/ecommerce/auth/verify-reset-code", {
      method: "POST", headers: { Authorization: "Bearer old-token" }, body: { email: "usuario@gmail.com", code: "000001" },
    }), (error) => error.status === 401 && error.code === code);
    assert.deepEqual(calls, ["https://store.test/api/v1/ecommerce/auth/verify-reset-code"]);
  });
}

test("ordinary authenticated requests still recover their session", async () => {
  const calls = [];
  const client = clientFixture(async (url, options) => {
    calls.push(url);
    if (url.endsWith("/refresh")) return json({ data: { accessToken: "new-token" } });
    return options.headers.get("Authorization") === "Bearer new-token"
      ? json({ success: true })
      : json({ error: { code: "TOKEN_EXPIRED", message: "expired" } }, 401);
  });
  const result = await client.apiRequest("/customers/me", { headers: { Authorization: "Bearer old-token" } });
  assert.equal(result.success, true);
  assert.equal(calls.length, 3);
  assert.ok(calls[1].endsWith("/ecommerce/auth/refresh"));
});

for (const code of ["INVALID_RESET_AUTHORIZATION", "TOKEN_EXPIRED"]) {
  test(`public password reset never refreshes the session for 401 ${code}`, async () => {
    const calls = [];
    const client = clientFixture(async (url) => {
      calls.push(url);
      return json({ success: false, error: { code, message: "private detail" } }, 401);
    });
    await assert.rejects(client.apiRequest("/ecommerce/auth/reset-password", {
      method: "POST", headers: { Authorization: "Bearer old-token" },
    }), (error) => error.status === 401 && error.code === code);
    assert.deepEqual(calls, ["https://store.test/api/v1/ecommerce/auth/reset-password"]);
  });
}
