import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import React from "react";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = new URL("../", import.meta.url);
const prefix = "@/features/password-recovery/";

export const GENERIC_MESSAGE = "Si el correo corresponde a una cuenta activa, recibirás las instrucciones para recuperar tu contraseña.";
export const successResponse = () => ({ success: true, data: { message: GENERIC_MESSAGE } });
export const TEST_RESET_AUTHORIZATION = "a".repeat(43);
export const verificationSuccessResponse = () => ({ success: true, data: { resetAuthorization: TEST_RESET_AUTHORIZATION, expiresIn: 600 } });
export const resetSuccessResponse = () => ({ success: true, data: { message: "Contraseña actualizada. Inicia sesión nuevamente." } });

export class TestApiError extends Error {
  constructor(status, code = null, message = "Private server detail") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function loadSourceModule(url, overrides = {}, globals = {}) {
  const filename = fileURLToPath(url);
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const loadedModule = { exports: {} };
  const factory = runInNewContext(`(function(require, module, exports) {${outputText}\n})`, {
    AbortController, Headers, Response, DOMException, setTimeout, clearTimeout, ...globals,
  }, { filename });
  factory((id) => {
    if (Object.hasOwn(overrides, id)) return overrides[id];
    if (id === "@/lib/api-client") return {
      ApiRequestError: TestApiError,
      apiRequest: async (path) => {
        if (path === "/ecommerce/auth/verify-reset-code") return verificationSuccessResponse();
        if (path === "/ecommerce/auth/reset-password") return resetSuccessResponse();
        return successResponse();
      },
    };
    if (id.startsWith(prefix)) {
      const relative = id.slice(prefix.length);
      const extension = existsSync(new URL(`${relative}.ts`, root)) ? ".ts" : ".tsx";
      return loadFeatureModule(`${relative}${extension}`, overrides, globals);
    }
    return require(id);
  }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

export function loadFeatureModule(relative, overrides = {}, globals = {}) {
  return loadSourceModule(new URL(relative, root), overrides, globals);
}

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// A small hook test driver for state, refs, effects and cleanup. HTTP and time are controlled.
export function createRecoveryHarness(serviceOverrides = {}) {
  const slots = [];
  const timers = new Map();
  let cursor = 0;
  let dirty = true;
  let mounted = true;
  let result;
  let now = 0;
  let timerId = 0;
  let updatesAfterUnmount = 0;
  const redirects = [];
  const router = { push: (url) => redirects.push(url) };
  const pendingEffects = new Set();
  const hooks = {
    ...React,
    useState(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: typeof initial === "function" ? initial() : initial };
      return [slots[index].value, (update) => {
        if (!mounted) { updatesAfterUnmount++; return; }
        const next = typeof update === "function" ? update(slots[index].value) : update;
        if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; }
      }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { current: initial };
      return slots[index];
    },
    useEffect(effect, dependencies) {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || dependencies.some((value, position) => !Object.is(value, previous.dependencies[position]))) {
        slots[index] = { dependencies, effect, cleanup: previous?.cleanup };
        pendingEffects.add(index);
      }
    },
  };
  const service = loadFeatureModule("password-recovery.service.ts");
  const exports = loadFeatureModule("hooks/usePasswordRecovery.ts", {
    react: hooks,
    "next/navigation": { useRouter: () => router },
    "@/features/password-recovery/password-recovery.service": { ...service, ...serviceOverrides },
  }, {
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  function flush() {
    let renders = 0;
    while (mounted && dirty) {
      if (++renders > 100) throw new Error("Hook did not settle");
      dirty = false;
      cursor = 0;
      result = exports.usePasswordRecovery();
      for (const index of [...pendingEffects]) {
        pendingEffects.delete(index);
        slots[index].cleanup?.();
        slots[index].cleanup = slots[index].effect();
      }
    }
    return result;
  }
  flush();
  return {
    exports,
    flush,
    get current() { return flush(); },
    get timerCount() { flush(); return timers.size; },
    get updatesAfterUnmount() { return updatesAfterUnmount; },
    get redirects() { return [...redirects]; },
    advance(milliseconds) {
      flush();
      const end = now + milliseconds;
      while (timers.size) {
        const [id, timer] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (timer.at > end) break;
        now = timer.at;
        timers.delete(id);
        timer.callback();
        flush();
      }
      now = end;
      return flush();
    },
    unmount() {
      mounted = false;
      for (const slot of slots) slot?.cleanup?.();
    },
  };
}

export async function runFlow(actions) {
  const harness = createRecoveryHarness();
  try {
    for (const action of actions) {
      const pending = action(harness.current);
      harness.flush();
      await pending;
      harness.flush();
    }
    return harness.current;
  } finally {
    harness.unmount();
  }
}
