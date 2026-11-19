import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadFeatureModule, runFlow } from "./recovery-test-utils.mjs";

const require = createRequire(import.meta.url);
const recoveryHook = loadFeatureModule("hooks/usePasswordRecovery.ts");

const enterVerification = [
  (flow) => flow.updateField("email", " usuario@gmail.com "),
  (flow) => flow.nextStep(),
];

test("typing all six digits preserves the leading zero and enables verification", async () => {
  const flow = await runFlow([
    ...enterVerification,
    ...Array.from("012345", (digit, index) => (current) => current.updateVerificationDigit(index, digit)),
  ]);
  assert.equal(flow.currentStep, "verification");
  assert.equal(flow.values.verificationCode, "012345");
  assert.equal(typeof flow.values.verificationCode, "string");
  assert.equal(flow.isVerificationCodeComplete, true);
});

test("a complete code advances after a successful verification response", async () => {
  const flow = await runFlow([...enterVerification, (current) => current.pasteVerificationCode("012345"), (current) => current.nextStep()]);
  assert.equal(flow.currentStep, "new-password");
});

test("pasting 012345 distributes exactly six digits", async () => {
  const flow = await runFlow([...enterVerification, (current) => current.pasteVerificationCode("012345")]);
  assert.equal(Array.from(flow.verificationDigits).join(","), "0,1,2,3,4,5");
});

test("paste ignores nonnumeric characters and caps the code at six digits", async () => {
  const flow = await runFlow([...enterVerification, (current) => current.pasteVerificationCode(" 0a1-2 3456789 ")]);
  assert.equal(flow.values.verificationCode, "012345");
  assert.equal(flow.verificationDigits.length, 6);
});

test("letters are rejected and an incomplete code cannot advance", async () => {
  const flow = await runFlow([
    ...enterVerification,
    (current) => current.pasteVerificationCode("12345"),
    (current) => current.updateVerificationDigit(5, "a"),
    (current) => current.nextStep(),
  ]);
  assert.equal(flow.currentStep, "verification");
  assert.equal(flow.verificationDigits[5], "");
  assert.equal(flow.isVerificationCodeComplete, false);
  assert.equal(flow.verificationError, "El código ingresado no es válido.");
});

test("editing a digit clears the prepared error", async () => {
  const flow = await runFlow([...enterVerification, (current) => current.nextStep(), (current) => current.updateVerificationDigit(0, "0")]);
  assert.equal(flow.verificationError, "");
});

test("changing email clears the email, all six digits and errors", async () => {
  const flow = await runFlow([
    ...enterVerification,
    (current) => current.pasteVerificationCode("012"),
    (current) => current.nextStep(),
    (current) => current.changeEmail(),
  ]);
  assert.equal(flow.currentStep, "identification");
  assert.equal(flow.values.email, "");
  assert.equal(flow.values.verificationCode, "");
  assert.equal(flow.verificationDigits.length, 6);
  assert.ok(flow.verificationDigits.every((digit) => digit === ""));
  assert.equal(flow.emailError, "");
  assert.equal(flow.verificationError, "");
  assert.equal(flow.confirmationError, "");
  assert.equal(flow.recoveryMessage, "");
});

test("going back to Identification clears the code and keeps the selected email", async () => {
  const flow = await runFlow([...enterVerification, (current) => current.pasteVerificationCode("012345"), (current) => current.previousStep()]);
  assert.equal(flow.currentStep, "identification");
  assert.equal(flow.values.email, "usuario@gmail.com");
  assert.equal(flow.values.verificationCode, "");
  assert.equal(flow.isVerificationCodeComplete, false);
});

test("entering Verification again never restores an old code", async () => {
  const flow = await runFlow([
    ...enterVerification,
    (current) => current.pasteVerificationCode("012345"),
    (current) => current.previousStep(),
    (current) => current.nextStep(),
  ]);
  assert.equal(flow.currentStep, "verification");
  assert.equal(flow.values.verificationCode, "");
  assert.equal(flow.verificationError, "");
});

function renderVerification(overrides = {}) {
  const inputs = [];
  const buttons = [];
  const focused = [];
  const runtime = require("react/jsx-runtime");
  const record = (factory) => (type, props, key) => {
    if (type === "input") inputs.push(props);
    if (type === "button") buttons.push(props);
    return factory(type, props, key);
  };
  const VerificationStep = loadFeatureModule("components/VerificationStep.tsx", {
    "react/jsx-runtime": { ...runtime, jsx: record(runtime.jsx), jsxs: record(runtime.jsxs) },
  }).default;
  const html = renderToStaticMarkup(React.createElement(VerificationStep, {
    email: "usuario@gmail.com",
    message: "Si el correo corresponde a una cuenta activa, recibirás las instrucciones para recuperar tu contraseña.",
    countdown: 60,
    resendLoading: false,
    resendError: "",
    onResend: () => {},
    digits: Array(6).fill(""),
    error: "",
    canVerify: false,
    isVerifying: false,
    onDigitChange: () => null,
    onCodePaste: () => null,
    onChangeEmail: () => {},
    onBack: () => {},
    onSubmit: () => {},
    ...overrides,
  }));
  inputs.forEach((input, index) => input.ref({ focus: () => focused.push(index) }));
  return { html, inputs, buttons, focused };
}

test("renders exactly six accessible, single-digit numeric inputs", () => {
  const { inputs } = renderVerification();
  assert.equal(inputs.length, 6);
  inputs.forEach((input, index) => {
    assert.equal(input["aria-label"], `Dígito ${index + 1} de 6`);
    assert.equal(input.inputMode, "numeric");
    assert.equal(input.maxLength, 1);
  });
});

test("typing a digit moves focus to the next input", () => {
  const changes = [];
  const { inputs, focused } = renderVerification({ onDigitChange: (index, value) => { changes.push([index, value]); return 1; } });
  inputs[0].onChange({ target: { value: "0" } });
  assert.deepEqual(changes, [[0, "0"]]);
  assert.deepEqual(focused, [1]);
});

test("Backspace clears an occupied input without moving focus", () => {
  const changes = [];
  const { inputs, focused } = renderVerification({
    digits: ["0", "1", "", "", "", ""],
    onDigitChange: (index, value) => { changes.push([index, value]); return index; },
  });
  let prevented = false;
  inputs[1].onKeyDown({ key: "Backspace", preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(changes, [[1, ""]]);
  assert.deepEqual(focused, []);
});

test("Backspace on an empty input moves focus to the previous input", () => {
  const { inputs, focused } = renderVerification();
  inputs[1].onKeyDown({ key: "Backspace", preventDefault: () => {} });
  assert.deepEqual(focused, [0]);
});

test("paste forwards the complete string and focuses the last filled input", () => {
  const pasted = [];
  const { inputs, focused } = renderVerification({ onCodePaste: (value) => { pasted.push(value); return 5; } });
  let prevented = false;
  inputs[0].onPaste({
    preventDefault: () => { prevented = true; },
    clipboardData: { getData: () => "012345" },
  });
  assert.equal(prevented, true);
  assert.deepEqual(pasted, ["012345"]);
  assert.deepEqual(focused, [5]);
});

test("Verify code uses a real disabled attribute until the code is complete", () => {
  const incomplete = renderVerification();
  assert.equal(incomplete.buttons.find((button) => button.type === "submit").disabled, true);
  assert.match(incomplete.html, /<button[^>]*type="submit"[^>]*disabled=""/);
  const complete = renderVerification({ digits: Array.from("012345"), canVerify: true });
  assert.equal(complete.buttons.find((button) => button.type === "submit").disabled, false);
});

test("verification loading blocks submit, digits and resend while preserving navigation", () => {
  const { html, inputs, buttons } = renderVerification({
    digits: Array.from("000001"), canVerify: true, countdown: 0, isVerifying: true,
  });
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /Verificando código\.\.\./);
  assert.equal(buttons.find((button) => button.type === "submit").disabled, true);
  assert.equal(buttons.find((button) => button.onClick && button.children === "Reenviar código").disabled, true);
  assert.ok(inputs.every((input) => input.disabled));
  assert.notEqual(buttons.find((button) => button.children === "Cambiar correo").disabled, true);
  assert.notEqual(buttons.find((button) => button.children === "Volver").disabled, true);
});

test("a pending resend also disables verification of the previous code", () => {
  const { inputs, buttons } = renderVerification({ digits: Array.from("000001"), canVerify: true, resendLoading: true });
  assert.equal(buttons.find((button) => button.type === "submit").disabled, true);
  assert.ok(inputs.every((input) => input.disabled));
});

test("the prepared error is linked to all six inputs", () => {
  const { html, inputs } = renderVerification({ error: "El código ingresado no es válido." });
  assert.match(html, /id="recovery-verification-error"[^>]*role="alert"/);
  inputs.forEach((input) => {
    assert.equal(input["aria-invalid"], true);
    assert.equal(input["aria-describedby"], "recovery-verification-error");
  });
});

test("Change email and Back call the provided hook handlers", () => {
  let changed = 0;
  let wentBack = 0;
  const { buttons } = renderVerification({ onChangeEmail: () => changed++, onBack: () => wentBack++ });
  buttons.find((button) => button.children === "Cambiar correo").onClick();
  buttons.find((button) => button.children === "Volver").onClick();
  assert.equal(changed, 1);
  assert.equal(wentBack, 1);
});

const enterNewPassword = [
  ...enterVerification,
  (flow) => flow.pasteVerificationCode("012345"),
  (flow) => flow.nextStep(),
];

test("password requirements update as the hook fields change", async () => {
  const flow = await runFlow([
    ...enterNewPassword,
    (current) => current.updateField("newPassword", "Pass"),
    (current) => {
      assert.equal(current.passwordRequirements.minimumLength, false);
      assert.equal(current.passwordRequirements.mixedCase, true);
      assert.equal(current.passwordRequirements.number, false);
      assert.equal(current.passwordRequirements.special, false);
      current.updateField("newPassword", "Password1!");
    },
    (current) => {
      assert.ok(Object.values(current.passwordRequirements).every(Boolean));
      assert.equal(current.canUpdatePassword, false);
      current.updateField("confirmPassword", "Password1!");
    },
  ]);
  assert.equal(flow.canUpdatePassword, true);
});

test("mismatched passwords show a live error that clears when corrected", async () => {
  const flow = await runFlow([
    ...enterNewPassword,
    (current) => current.updateField("newPassword", "Password123!"),
    (current) => current.updateField("confirmPassword", "password123!"),
    (current) => {
      assert.equal(current.confirmationError, "Las contraseñas no coinciden.");
      assert.equal(current.canUpdatePassword, false);
      current.updateField("confirmPassword", "Password123!");
    },
  ]);
  assert.equal(flow.confirmationError, "");
  assert.equal(flow.canUpdatePassword, true);
});

test("the hook keeps password spaces and validates exact equality", async () => {
  const flow = await runFlow([
    ...enterNewPassword,
    (current) => current.updateField("newPassword", " Password1! "),
    (current) => current.updateField("confirmPassword", " Password1! "),
  ]);
  assert.equal(flow.values.newPassword, " Password1! ");
  assert.equal(flow.values.confirmPassword, " Password1! ");
  assert.equal(flow.canUpdatePassword, true);
});

test("valid password fields alone do not clear the form or open the success modal", async () => {
  const flow = await runFlow([
    ...enterNewPassword,
    (current) => current.updateField("newPassword", "Password1!"),
    (current) => current.updateField("confirmPassword", "Password1!"),
    (current) => assert.equal(current.canUpdatePassword, true),
  ]);
  assert.equal(flow.currentStep, "new-password");
  assert.equal(flow.values.newPassword, "Password1!");
  assert.equal(flow.values.confirmPassword, "Password1!");
  const Page = loadFeatureModule("components/PasswordRecoveryPage.tsx", {
    "@/features/password-recovery/hooks/usePasswordRecovery": { ...recoveryHook, usePasswordRecovery: () => flow },
  }).default;
  const html = renderToStaticMarkup(React.createElement(Page));
  const activeStep = html.match(/<li[^>]*aria-current="step"[\s\S]*?<\/li>/)?.[0];
  assert.match(activeStep, /Nueva contraseña/);
  assert.doesNotMatch(html, /<dialog|¡Contraseña actualizada con éxito!|Proceso finalizado/);
});

test("an invalid submit cannot complete or clear the password form", async () => {
  const flow = await runFlow([
    ...enterNewPassword,
    (current) => current.updateField("newPassword", "short"),
    (current) => current.updateField("confirmPassword", "short"),
    (current) => current.nextStep(),
  ]);
  assert.equal(flow.currentStep, "new-password");
  assert.equal(flow.values.newPassword, "short");
});

const passwordValidation = loadFeatureModule("lib/recovery-validation.ts");

function renderNewPassword(newPassword = "", confirmPassword = "", overrides = {}) {
  const inputs = [];
  const buttons = [];
  const items = [];
  const forms = [];
  const runtime = require("react/jsx-runtime");
  const record = (factory) => (type, props, key) => {
    if (type === "input") inputs.push(props);
    if (type === "button") buttons.push(props);
    if (type === "li") items.push(props);
    if (type === "form") forms.push(props);
    return factory(type, props, key);
  };
  const NewPasswordStep = loadFeatureModule("components/NewPasswordStep.tsx", {
    "react/jsx-runtime": { ...runtime, jsx: record(runtime.jsx), jsxs: record(runtime.jsxs) },
  }).default;
  const html = renderToStaticMarkup(React.createElement(NewPasswordStep, {
    newPassword,
    confirmPassword,
    requirements: passwordValidation.evaluateRecoveryPasswordRequirements(newPassword),
    confirmationError: confirmPassword && newPassword !== confirmPassword ? "Las contraseñas no coinciden." : "",
    canSubmit: passwordValidation.validateRecoveryPasswords(newPassword, confirmPassword),
    isResetting: false,
    isComplete: false,
    resetError: "",
    onNewPasswordChange: () => {},
    onConfirmPasswordChange: () => {},
    onSubmit: () => {},
    ...overrides,
  }));
  return { html, inputs, buttons, items, forms };
}

for (const [password, confirmation] of [
  ["", ""], ["Password1", ""], ["", "Password1"],
  ["Pass1!", "Pass1!"], ["password1", "password1"],
  ["PASSWORD1", "PASSWORD1"], ["Password", "Password"], ["Password1", "Password2"],
  ["Password1", "Password1"], ["Password!", "Password!"],
  ["Aa1!" + "x".repeat(97), "Aa1!" + "x".repeat(97)],
]) {
  test(`Update password is disabled for invalid fields: ${JSON.stringify([password, confirmation])}`, () => {
    const { html, buttons } = renderNewPassword(password, confirmation);
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].type, "submit");
    assert.equal(buttons[0].disabled, true);
    assert.match(html, /<button[^>]*disabled=""/);
  });
}

for (const password of ["Password1!", "Password_1"]) {
  test(`Update password is enabled for matching valid fields: ${password}`, () => {
    const { buttons } = renderNewPassword(password, password);
    assert.equal(buttons[0].disabled, false);
    assert.equal(buttons[0].children, "Actualizar contraseña");
  });
}

test("requirements turn green individually while unmet requirements remain neutral", () => {
  assert.equal(renderNewPassword().items.filter((item) => item.className.includes("text-brand-success")).length, 0);
  const partial = renderNewPassword("Password");
  assert.equal(partial.items.filter((item) => item.className.includes("text-brand-success")).length, 2);
  const withNumber = renderNewPassword("Password1");
  assert.equal(withNumber.items.filter((item) => item.className.includes("text-brand-success")).length, 3);
  assert.ok(renderNewPassword("Password1!").items.every((item) => item.className.includes("text-brand-success")));
});

test("password reset loading disables submit and fields and exposes busy state", () => {
  const { html, inputs, buttons } = renderNewPassword("Password1!", "Password1!", { isResetting: true });
  assert.equal(buttons[0].disabled, true);
  assert.equal(buttons[0].children, "Actualizando contraseña...");
  assert.ok(inputs.every((input) => input.disabled));
  assert.match(html, /aria-busy="true"/);
});

test("missing authorization disables submit even when both password fields are valid", () => {
  const { buttons } = renderNewPassword("Password1!", "Password1!", { canSubmit: false });
  assert.equal(buttons[0].disabled, true);
});

test("reset errors are announced and server confirmation errors mark the confirmation field", () => {
  const generic = renderNewPassword("Password1!", "Password1!", { resetError: "Revisa los datos." });
  assert.match(generic.html, /id="recovery-reset-error"[^>]*role="alert"/);
  const mismatch = renderNewPassword("Password1!", "Password1!", { confirmationError: "Las contraseñas no coinciden." });
  assert.equal(mismatch.inputs[1]["aria-invalid"], true);
  assert.equal(mismatch.inputs[1]["aria-describedby"], "recovery-confirm-error");
});

test("step three has no Back control and links the mismatch error to confirmation", () => {
  const { html, inputs, buttons } = renderNewPassword("Password1", "Password2");
  assert.equal(buttons.length, 1);
  assert.doesNotMatch(html, /Volver|<a\b/);
  assert.equal(inputs[1]["aria-invalid"], true);
  assert.equal(inputs[1]["aria-describedby"], "recovery-confirm-error");
  assert.match(html, /id="recovery-confirm-error"[^>]*role="alert"/);
});

test("password inputs forward their exact strings and the form handles submit", () => {
  const changed = [];
  let submitted = 0;
  const { inputs, forms } = renderNewPassword("", "", {
    onNewPasswordChange: (value) => changed.push(value),
    onConfirmPasswordChange: (value) => changed.push(value),
    onSubmit: () => submitted++,
  });
  inputs[0].onChange({ target: { value: " Password1 " } });
  inputs[1].onChange({ target: { value: " Password1 " } });
  assert.deepEqual(changed, [" Password1 ", " Password1 "]);
  let prevented = false;
  forms[0].onSubmit({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(submitted, 1);
});

test("the success modal stays absent unless explicitly opened", () => {
  const Modal = loadFeatureModule("components/RecoverySuccessModal.tsx").default;
  assert.equal(renderToStaticMarkup(React.createElement(Modal, { isOpen: false, onClose: () => {} })), "");
});

test("the prepared success modal has the exact message and a controlled close action", () => {
  let closeButton;
  let dialog;
  let closed = 0;
  const runtime = require("react/jsx-runtime");
  const record = (factory) => (type, props, key) => {
    if (type === "button") closeButton = props;
    if (type === "dialog") dialog = props;
    return factory(type, props, key);
  };
  const Modal = loadFeatureModule("components/RecoverySuccessModal.tsx", {
    "react/jsx-runtime": { ...runtime, jsx: record(runtime.jsx), jsxs: record(runtime.jsxs) },
  }).default;
  const html = renderToStaticMarkup(React.createElement(Modal, { isOpen: true, onClose: () => closed++ }));
  assert.match(html, /¡Contraseña actualizada con éxito!/);
  assert.equal(dialog["aria-labelledby"], "recovery-success-title");
  closeButton.onClick();
  let prevented = false;
  dialog.onCancel({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(closed, 2);
});
