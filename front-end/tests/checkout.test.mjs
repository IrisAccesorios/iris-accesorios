import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function load(relative, dependencies = {}, globals = {}) {
  const url = new URL("../src/" + relative, import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(url, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency: " + name);
      return dependencies[name];
    },
    ...globals,
  }, { filename: url.pathname });

  return exports;
}

const validation = load("components/checkout/Checkout.validation.ts", {
  "@/lib/validations/dui": load("lib/validations/dui.ts"),
});
const errors = load("components/checkout/Checkout.errors.ts", { "./Checkout.validation": validation });
const contact = { fullName: "Cliente de prueba", email: "prueba@example.com", dui: "123456784", phone: "71234567" };

test("validates empty email separately and sends trimmed contact values", () => {
  assert.equal(validation.validateContact({ ...contact, email: "  " }).email, validation.EMAIL_REQUIRED);
  assert.equal(validation.validateContact({ ...contact, email: "test@test" }).email, validation.EMAIL_INVALID);
  for (const email of ["a..b@example.com", ".a@example.com", "a@-example.com", "a@example..com", "a@@example.com"]) {
    assert.equal(validation.validateContact({ ...contact, email }).email, validation.EMAIL_INVALID, email);
  }
  assert.equal(validation.validateContact({ ...contact, email: "nombre+compras@correo.com.sv" }).email, undefined);
  assert.equal(validation.validateContact({ ...contact, email: "cliente@gmail.boooon" }).email, validation.EMAIL_GMAIL_INVALID);
  assert.equal(validation.validateContact({ ...contact, email: "cliente+compras@GMAIL.COM" }).email, undefined);
  assert.equal(validation.validateContact({ ...contact, email: " test@example.com " }).email, undefined);

  const normalized = validation.normalizeContact({ ...contact, email: " test@example.com ", phone: " 7123 4567 " });
  assert.equal(normalized.email, "test@example.com");
  assert.equal(normalized.phone, "7123 4567");
});

test("validates the current Salvadoran checkout phone formats", () => {
  assert.equal(validation.formatCheckoutPhoneInput("4444444444444"), "44444444");
  assert.equal(validation.formatCheckoutPhoneInput("+503 7123-4567"), "71234567");
  assert.equal(validation.validateContact({ ...contact, phone: " " }).phone, validation.PHONE_REQUIRED);
  for (const phone of ["71234567", "7123 4567", "+50371234567"]) {
    assert.equal(validation.validateContact({ ...contact, phone }).phone, undefined, phone);
  }
  for (const phone of ["01234567", "7123-4567", "+50271234567", "7123456", "+5037123 4567"]) {
    assert.equal(validation.validateContact({ ...contact, phone }).phone, validation.PHONE_INVALID, phone);
  }
});

test("requires a branch for pickup and rejects pay at store for home delivery", () => {
  const shipping = { branchId: "", departmentId: "1", districtId: "2", city: "San Salvador", addressLine: "Dirección de prueba" };
  assert.equal(validation.validateShipping("STORE_PICKUP", shipping)?.message, validation.BRANCH_REQUIRED);
  assert.equal(validation.validateShipping("STORE_PICKUP", { ...shipping, branchId: "branch" }), undefined);
  assert.equal(validation.validateShipping("HOME_DELIVERY", shipping), undefined);
  assert.equal(validation.validatePayment("PAY_AT_STORE", "HOME_DELIVERY", {})?.message, validation.INCOMPATIBLE_PAYMENT);
  assert.equal(validation.validatePayment("PAY_AT_STORE", "STORE_PICKUP", {}), undefined);
});

test("maps field errors to inputs and inventory or price conflicts to the summary", () => {
  const phone = errors.toCheckoutIssue("INVALID_CONTACT_PHONE", "Invalid phone", { field: "contact.phone" });
  assert.equal(phone.step, "contact");
  assert.equal(phone.field, validation.CONTACT_FIELDS.phone);
  assert.equal(errors.toCheckoutIssue("STOCK_CONFLICT", "Sin stock").field, "checkout-summary");
  assert.equal(errors.toCheckoutIssue("PRICE_CHANGED", "Precio cambió").field, "checkout-summary");
  assert.equal(errors.toCheckoutIssue("UNEXPECTED", "Internal server detail").message, errors.CHECKOUT_FAILURE);
});

test("maps the pickup payload and preserves the nested Backend error details", async () => {
  class ApiRequestError extends Error {
    status = 400;
    response = { error: { code: "INVALID_CONTACT_PHONE", details: { field: "contact.phone" } } };
  }
  const calls = [];
  const checkout = load("services/checkout/checkout.service.ts", {
    "@/lib/api-client": {
      ApiRequestError,
      apiRequest: async (url, options) => {
        calls.push({ url, ...options });
        if (url === "/orders/checkout") throw new ApiRequestError("Invalid phone");
        return { data: {} };
      },
    },
    "@/lib/auth-session": { readAccessToken: () => null },
    "@/lib/cart-token": { readCartToken: () => "test-cart" },
    "@/components/checkout/Checkout.validation": validation,
  });
  const request = {
    source: "CART",
    contact: { ...contact, email: " prueba@example.com " },
    deliveryType: "STORE_PICKUP",
    delivery: { branchId: "branch" },
    paymentMethod: "PAY_AT_STORE",
    saveAddress: true,
  };
  const controller = new AbortController();
  await checkout.getCheckoutPreview(request, controller.signal);
  assert.equal(calls[0].signal, controller.signal);
  await assert.rejects(checkout.createCheckout(request, "test-attempt"), (error) => {
    assert.equal(error.code, "INVALID_CONTACT_PHONE");
    assert.equal(error.details.field, "contact.phone");
    return true;
  });
  for (const call of calls) {
    assert.equal(call.body.contact.email, "prueba@example.com");
    assert.equal(call.body.delivery.branchId, "branch");
    assert.equal(call.body.delivery.deliveryType, "STORE_PICKUP");
    assert.equal(Object.hasOwn(call.body.delivery, "addressLine"), false);
    assert.equal(Object.hasOwn(call.body, "saveAddress"), false);
  }
});

test("legal draft is scoped to its origin, consumed once and cleared on expiry", () => {
  let expire;
  const { createLegalDraft, getLegalReturnPath } = load("features/legal-acceptance/legal-navigation.ts", {}, {
    setTimeout: (callback) => { expire = callback; return 1; },
    clearTimeout: () => { expire = undefined; },
  });
  assert.equal(getLegalReturnPath("checkout-buy-now"), "/checkout?source=buy-now");
  assert.equal(getLegalReturnPath("https://example.com"), undefined);
  const draft = createLegalDraft();
  draft.save("checkout-buy-now", "checkout state");
  assert.equal(draft.take("checkout"), undefined);
  assert.equal(draft.take("checkout-buy-now"), "checkout state");
  assert.equal(draft.take("checkout-buy-now"), undefined);
  assert.equal(expire, undefined);

  draft.save("registro", "registration state");
  expire();
  assert.equal(draft.take("registro"), undefined);
});
