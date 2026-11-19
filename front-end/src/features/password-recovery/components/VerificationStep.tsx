"use client";

import { useRef } from "react";

import { VERIFICATION_CODE_LENGTH } from "@/features/password-recovery/lib/recovery-validation";

type VerificationStepProps = {
  email: string;
  message: string;
  countdown: number;
  resendLoading: boolean;
  resendError: string;
  onResend: () => void;
  digits: readonly string[];
  error: string;
  canVerify: boolean;
  isVerifying: boolean;
  onDigitChange: (index: number, value: string) => number | null;
  onCodePaste: (value: string) => number | null;
  onChangeEmail: () => void;
  onBack: () => void;
  onSubmit: () => void;
};

const primaryButtonClassName =
  "inline-flex min-h-12 min-w-0 flex-1 items-center justify-center rounded-lg bg-brand-primary px-4 py-3 text-center text-sm font-semibold text-brand-text-claro transition-colors hover:bg-brand-primary-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20 disabled:cursor-not-allowed disabled:opacity-60";
const secondaryButtonClassName =
  "inline-flex min-h-12 shrink-0 items-center justify-center rounded-lg border border-brand-primary bg-brand-surface px-4 py-3 text-center text-sm font-semibold text-brand-primary transition-colors hover:bg-brand-primary-soft focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20";

export default function VerificationStep({
  email,
  message,
  countdown,
  resendLoading,
  resendError,
  onResend,
  digits,
  error,
  canVerify,
  isVerifying,
  onDigitChange,
  onCodePaste,
  onChangeEmail,
  onBack,
  onSubmit,
}: VerificationStepProps) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const atIndex = email.lastIndexOf("@");
  const maskedEmail = atIndex > 0
    ? `${email.slice(0, 1)}••••${atIndex > 3 ? email.slice(atIndex - 2, atIndex) : ""}${email.slice(atIndex)}`
    : "tu correo";

  function focusInput(index: number | null) {
    if (index !== null) inputRefs.current[index]?.focus();
  }

  return (
    <>
      <p id="recovery-step-description" role="status" className="text-sm leading-6 text-brand-text-oscuro wrap-anywhere">
        Si <strong className="font-semibold">{maskedEmail}</strong> corresponde a una cuenta activa,
        recibirás un código de 6 dígitos. Puede tardar unos minutos.
        <span className="sr-only"> {message}</span>
      </p>

      <form
        className="mt-5 space-y-4"
        aria-labelledby="recovery-step-title"
        aria-describedby="recovery-step-description"
        aria-busy={isVerifying}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {error ? (
          <p id="recovery-verification-error" role="alert" className="rounded-md bg-brand-danger-soft px-4 py-3 text-sm leading-6 text-brand-danger">
            {error}
          </p>
        ) : null}

        <fieldset className="min-w-0">
          <legend className="mb-3 text-sm font-medium text-brand-text-oscuro">
            Código de verificación
          </legend>
          <div className="grid w-full grid-cols-6 gap-2 sm:gap-4">
            {Array.from({ length: VERIFICATION_CODE_LENGTH }, (_, index) => (
              <input
                key={index}
                ref={(input) => { inputRefs.current[index] = input; }}
                name={`verificationDigit${index + 1}`}
                type="text"
                inputMode="numeric"
                pattern="[0-9]"
                maxLength={1}
                autoComplete={index === 0 ? "one-time-code" : "off"}
                value={digits[index] ?? ""}
                disabled={isVerifying || resendLoading}
                aria-label={`Dígito ${index + 1} de ${VERIFICATION_CODE_LENGTH}`}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "recovery-verification-error" : undefined}
                className="h-12 w-full min-w-0 rounded-md border border-brand-border bg-brand-surface text-center text-lg font-semibold text-brand-text-oscuro outline-none transition focus:border-brand-primary focus:ring-4 focus:ring-brand-primary/10 aria-invalid:border-brand-danger aria-invalid:focus:ring-brand-danger/10 sm:h-14"
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => {
                  const value = event.target.value;
                  focusInput(value.length > 1 ? onCodePaste(value) : onDigitChange(index, value));
                }}
                onKeyDown={(event) => {
                  if (event.key === "Backspace") {
                    event.preventDefault();
                    if (digits[index]) onDigitChange(index, "");
                    else focusInput(Math.max(0, index - 1));
                  } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault();
                    focusInput(Math.max(0, Math.min(VERIFICATION_CODE_LENGTH - 1, index + (event.key === "ArrowLeft" ? -1 : 1))));
                  }
                }}
                onPaste={(event) => {
                  event.preventDefault();
                  focusInput(onCodePaste(event.clipboardData.getData("text")));
                }}
              />
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs">
        <button
          type="button"
          disabled={countdown > 0 || resendLoading || isVerifying}
          aria-busy={resendLoading}
          onClick={onResend}
          className="min-h-9 rounded font-medium text-brand-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20 disabled:cursor-not-allowed disabled:text-brand-text-muted disabled:no-underline"
        >
          {resendLoading ? "Reenviando código..." : countdown > 0 ? `Reenviar código en ${countdown} s` : "Reenviar código"}
        </button>
        <p className="leading-5 text-brand-text-muted">
          ¿No es tu correo?{" "}
          <button
            type="button"
            onClick={onChangeEmail}
            className="rounded font-semibold text-brand-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20"
          >
            Cambiar correo
          </button>
        </p>
        </div>
        {resendError ? (
          <p role="alert" className="rounded-md bg-brand-danger-soft px-4 py-3 text-sm leading-6 text-brand-danger">{resendError}</p>
        ) : null}

        <div className="flex items-stretch gap-3">
          <button type="button" onClick={onBack} className={secondaryButtonClassName}>
            Volver
          </button>
          <button type="submit" disabled={!canVerify || isVerifying || resendLoading} className={primaryButtonClassName}>
            {isVerifying ? "Verificando código..." : "Verificar código"}
          </button>
        </div>
      </form>
    </>
  );
}
