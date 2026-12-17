import { PaymentAttemptEnvironment } from '../../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import {
  assertPaymentAttemptEnvironmentMatch,
  assertValidPaymentAttemptTransition,
  canTransitionPaymentAttemptStatus,
  CHARGEABLE_PAYMENT_ATTEMPT_STATUSES,
  InvalidPaymentAttemptTransitionError,
  InvalidPaymentAttemptUrlError,
  isChargeablePaymentAttemptStatus,
  isTerminalPaymentAttemptStatus,
  PAYMENT_ATTEMPT_ALLOWED_TRANSITIONS,
  PAYMENT_ATTEMPT_FAILURE_REASON_MAX_LENGTH,
  PaymentAttemptEnvironmentMismatchError,
  sanitizePaymentAttemptFailureReason,
  TERMINAL_PAYMENT_ATTEMPT_STATUSES,
  validateWompiPaymentUrl,
} from './payment-attempt-state.policy';

describe('payment-attempt-state.policy (BE-WOMPI-07)', () => {
  it('define exactamente los 7 estados oficiales clasificados en cobrables y terminales', () => {
    expect(Object.values(PaymentAttemptStatus)).toEqual([
      'CREATING',
      'ACTIVE',
      'UNKNOWN',
      'APPROVED',
      'FAILED',
      'EXPIRED',
      'DISABLED',
    ]);

    expect(CHARGEABLE_PAYMENT_ATTEMPT_STATUSES).toEqual([
      PaymentAttemptStatus.CREATING,
      PaymentAttemptStatus.ACTIVE,
      PaymentAttemptStatus.UNKNOWN,
    ]);
    expect(TERMINAL_PAYMENT_ATTEMPT_STATUSES).toEqual([
      PaymentAttemptStatus.APPROVED,
      PaymentAttemptStatus.FAILED,
      PaymentAttemptStatus.EXPIRED,
      PaymentAttemptStatus.DISABLED,
    ]);

    for (const s of CHARGEABLE_PAYMENT_ATTEMPT_STATUSES) {
      expect(isChargeablePaymentAttemptStatus(s)).toBe(true);
      expect(isTerminalPaymentAttemptStatus(s)).toBe(false);
    }
    for (const s of TERMINAL_PAYMENT_ATTEMPT_STATUSES) {
      expect(isChargeablePaymentAttemptStatus(s)).toBe(false);
      expect(isTerminalPaymentAttemptStatus(s)).toBe(true);
    }
  });

  it('valida toda la matriz de transiciones autorizadas y rechaza transiciones inválidas', () => {
    const allStatuses = Object.values(PaymentAttemptStatus);

    for (const from of allStatuses) {
      const allowed = PAYMENT_ATTEMPT_ALLOWED_TRANSITIONS[from];
      for (const to of allStatuses) {
        if (allowed.includes(to)) {
          expect(canTransitionPaymentAttemptStatus(from, to)).toBe(true);
          expect(() =>
            assertValidPaymentAttemptTransition(from, to),
          ).not.toThrow();
        } else {
          expect(canTransitionPaymentAttemptStatus(from, to)).toBe(false);
          expect(() => assertValidPaymentAttemptTransition(from, to)).toThrow(
            InvalidPaymentAttemptTransitionError,
          );
        }
      }
    }

    // Casos críticos explícitos
    expect(() =>
      assertValidPaymentAttemptTransition(
        PaymentAttemptStatus.APPROVED,
        PaymentAttemptStatus.FAILED,
      ),
    ).toThrow(InvalidPaymentAttemptTransitionError);
    expect(() =>
      assertValidPaymentAttemptTransition(
        PaymentAttemptStatus.EXPIRED,
        PaymentAttemptStatus.ACTIVE,
      ),
    ).toThrow(InvalidPaymentAttemptTransitionError);
    expect(() =>
      assertValidPaymentAttemptTransition(
        PaymentAttemptStatus.DISABLED,
        PaymentAttemptStatus.ACTIVE,
      ),
    ).toThrow(InvalidPaymentAttemptTransitionError);
  });

  it('valida estrictamente paymentUrl HTTPS hacia hosts oficiales de Wompi', () => {
    expect(validateWompiPaymentUrl('https://lk.wompi.sv/MockLink01')).toBe(
      'https://lk.wompi.sv/MockLink01',
    );
    expect(
      validateWompiPaymentUrl('https://pagos.wompi.sv/EnlacePago/MockLink01'),
    ).toBe('https://pagos.wompi.sv/EnlacePago/MockLink01');

    const invalidUrls = [
      '',
      '   ',
      'not-a-url',
      'http://lk.wompi.sv/MockLink01',
      'javascript:alert(1)',
      'https://user:pass@lk.wompi.sv/MockLink01',
      'https://127.0.0.1/MockLink01',
      'https://evil.example.com/pay',
      'https://lk.wompi.sv.evil.com/pay',
      `https://lk.wompi.sv/${'a'.repeat(1000)}`,
    ];

    for (const bad of invalidUrls) {
      expect(() => validateWompiPaymentUrl(bad)).toThrow(
        InvalidPaymentAttemptUrlError,
      );
    }
  });

  it('rechaza cualquier mezcla entre ambiente test y production', () => {
    expect(() =>
      assertPaymentAttemptEnvironmentMatch(
        PaymentAttemptEnvironment.TEST,
        PaymentAttemptEnvironment.TEST,
      ),
    ).not.toThrow();

    expect(() =>
      assertPaymentAttemptEnvironmentMatch(
        PaymentAttemptEnvironment.TEST,
        PaymentAttemptEnvironment.PRODUCTION,
      ),
    ).toThrow(PaymentAttemptEnvironmentMismatchError);

    expect(() =>
      assertPaymentAttemptEnvironmentMatch(
        PaymentAttemptEnvironment.PRODUCTION,
        PaymentAttemptEnvironment.TEST,
      ),
    ).toThrow(PaymentAttemptEnvironmentMismatchError);
  });

  it('sanitiza tokens y PII en failureReason y acota la longitud a 500 caracteres', () => {
    const raw =
      'Fallo con Bearer abc.def.ghi para cliente@example.com secret=' +
      'x'.repeat(600);
    const sanitized = sanitizePaymentAttemptFailureReason(raw);

    expect(sanitized).not.toBeNull();
    expect(sanitized!).not.toContain('abc.def.ghi');
    expect(sanitized!).not.toContain('cliente@example.com');
    expect(sanitized!.length).toBeLessThanOrEqual(
      PAYMENT_ATTEMPT_FAILURE_REASON_MAX_LENGTH,
    );
  });
});
