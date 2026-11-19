import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateRecoveryPasswordRequirements,
  validateRecoveryEmail,
  validateRecoveryPasswords,
  validateVerificationCode,
} from "./recovery-validation.ts";

for (const email of ["", "     "]) {
  test(`rejects an empty email: ${JSON.stringify(email)}`, () => {
    assert.deepEqual(validateRecoveryEmail(email), {
      valid: false,
      error: "Ingresa tu correo",
    });
  });
}

for (const email of ["hola", "prueba@", "@gmail.com", "usuario @gmail.com", "a@b@correo.com"]) {
  test(`rejects an invalid email: ${email}`, () => {
    assert.deepEqual(validateRecoveryEmail(email), {
      valid: false,
      error: "Ingresa un correo válido",
    });
  });
}

for (const email of ["usuario@gmail.com", "   usuario@gmail.com   "]) {
  test(`returns the normalized email: ${JSON.stringify(email)}`, () => {
    assert.deepEqual(validateRecoveryEmail(email), {
      valid: true,
      email: "usuario@gmail.com",
    });
  });
}

test("preserves the email casing and valid plus addressing", () => {
  assert.deepEqual(validateRecoveryEmail(" Usuario+cuenta@Gmail.com "), {
    valid: true,
    email: "Usuario+cuenta@Gmail.com",
  });
});

for (const code of ["012345", "000000", "123456"]) {
  test(`accepts six digits without losing leading zeros: ${code}`, () => {
    assert.equal(validateVerificationCode(code), true);
  });
}

for (const code of ["", "12345", "1234567", "12a456", " 012345", "012345 "]) {
  test(`rejects an incomplete or malformed code: ${JSON.stringify(code)}`, () => {
    assert.equal(validateVerificationCode(code), false);
  });
}

test("password length requires at least eight characters", () => {
  assert.equal(evaluateRecoveryPasswordRequirements("Pass1!").minimumLength, false);
  assert.equal(evaluateRecoveryPasswordRequirements("Password").minimumLength, true);
});

test("password casing requires both uppercase and lowercase letters", () => {
  assert.equal(evaluateRecoveryPasswordRequirements("password1").mixedCase, false);
  assert.equal(evaluateRecoveryPasswordRequirements("PASSWORD1").mixedCase, false);
  assert.equal(evaluateRecoveryPasswordRequirements("Password1").mixedCase, true);
});

test("password requires a number and a symbol independently", () => {
  assert.equal(evaluateRecoveryPasswordRequirements("Password1").number, true);
  assert.equal(evaluateRecoveryPasswordRequirements("Password1").special, false);
  assert.equal(evaluateRecoveryPasswordRequirements("Password!").number, false);
  assert.equal(evaluateRecoveryPasswordRequirements("Password!").special, true);
  assert.equal(validateRecoveryPasswords("Password1", "Password1"), false);
  assert.equal(validateRecoveryPasswords("Password!", "Password!"), false);
  assert.equal(validateRecoveryPasswords("Password1!", "Password1!"), true);
});

test("spaces and letters do not count as a number or special character", () => {
  assert.equal(evaluateRecoveryPasswordRequirements("Password ").special, false);
  assert.equal(evaluateRecoveryPasswordRequirements("Passwordñ").special, false);
});

test("password accepts 8 through 100 characters and rejects 101", () => {
  for (const length of [8, 100]) {
    const password = "Aa1!" + "x".repeat(length - 4);
    assert.equal(validateRecoveryPasswords(password, password), true);
  }
  const tooLong = "Aa1!" + "x".repeat(97);
  assert.equal(evaluateRecoveryPasswordRequirements(tooLong).maximumLength, false);
  assert.equal(validateRecoveryPasswords(tooLong, tooLong), false);
});

test("password rejects line breaks and requires the ASCII letters and digit accepted by backend", () => {
  for (const password of ["Password1!\n", "Password1!\r", "Password1!\u2028", "ááááÁÁ1!", "Password١!"]) {
    assert.equal(validateRecoveryPasswords(password, password), false);
  }
});

test("password matching is exact and case sensitive", () => {
  assert.equal(validateRecoveryPasswords("Password123!", "Password123!"), true);
  assert.equal(validateRecoveryPasswords("Password123!", "password123!"), false);
  assert.equal(validateRecoveryPasswords("Password123!", "Password123?"), false);
});

for (const [password, confirmation] of [["", ""], ["Password1", ""], ["", "Password1"]]) {
  test(`both password fields must be present: ${JSON.stringify([password, confirmation])}`, () => {
    assert.equal(validateRecoveryPasswords(password, confirmation), false);
  });
}

for (const password of ["Pass1!", "password1", "PASSWORD1", "Password"]) {
  test(`matching passwords still must satisfy every rule: ${password}`, () => {
    assert.equal(validateRecoveryPasswords(password, password), false);
  });
}

test("password validation never trims or changes the actual value", () => {
  assert.equal(validateRecoveryPasswords(" Password1! ", " Password1! "), true);
  assert.equal(validateRecoveryPasswords(" Password1! ", "Password1!"), false);
});
