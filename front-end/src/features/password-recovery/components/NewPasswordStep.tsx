"use client";

import { CheckCircle2, Circle, LockKeyhole } from "lucide-react";

import type { RecoveryPasswordRequirements } from "@/features/password-recovery/lib/recovery-validation";

type NewPasswordStepProps = {
  newPassword: string;
  confirmPassword: string;
  requirements: RecoveryPasswordRequirements;
  confirmationError: string;
  canSubmit: boolean;
  isResetting: boolean;
  isComplete: boolean;
  resetError: string;
  onNewPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
  onSubmit: () => void;
};

const rules = [
  { id: "minimumLength", label: "Mínimo 8 caracteres" },
  { id: "mixedCase", label: "Una letra mayúscula y una minúscula" },
  { id: "number", label: "Un número" },
  { id: "special", label: "Un símbolo o carácter especial" },
] as const;

const inputClassName =
  "h-12 w-full min-w-0 rounded-lg border border-brand-border bg-brand-surface pl-11 pr-4 text-sm text-brand-text-oscuro outline-none transition placeholder:text-brand-text-muted focus:border-brand-primary focus:ring-4 focus:ring-brand-primary/10 aria-invalid:border-brand-danger aria-invalid:focus:ring-brand-danger/10";

export default function NewPasswordStep({
  newPassword,
  confirmPassword,
  requirements,
  confirmationError,
  canSubmit,
  isResetting,
  isComplete,
  resetError,
  onNewPasswordChange,
  onConfirmPasswordChange,
  onSubmit,
}: NewPasswordStepProps) {
  return (
    <>
      <p role="status" className="flex items-center gap-2 rounded-lg bg-brand-success-soft px-3 py-2 text-sm leading-5 text-brand-success">
        <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
        Código verificado correctamente
      </p>
      <p id="recovery-step-description" className="mt-3 text-sm leading-6 text-brand-text-oscuro">
        Ingresa tu nueva contraseña. Debe cumplir con los requisitos de seguridad.
      </p>

      <form
        className="mt-4 space-y-3"
        aria-labelledby="recovery-step-title"
        aria-describedby={resetError ? "recovery-step-description recovery-reset-error" : "recovery-step-description"}
        aria-busy={isResetting}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div>
          <label htmlFor="recovery-password" className="mb-2 block text-sm font-medium text-brand-text-oscuro">
            Nueva contraseña
          </label>
          <div className="relative">
            <input
              id="recovery-password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={100}
              disabled={isResetting || isComplete}
              value={newPassword}
              onChange={(event) => onNewPasswordChange(event.target.value)}
              placeholder="Nueva contraseña"
              aria-describedby="recovery-password-requirements"
              className={inputClassName}
            />
            <LockKeyhole className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-brand-text-muted" aria-hidden="true" />
          </div>
        </div>

        <div>
          <label htmlFor="recovery-confirm-password" className="mb-2 block text-sm font-medium text-brand-text-oscuro">
            Repetir contraseña
          </label>
          <div className="relative">
          <input
            id="recovery-confirm-password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            maxLength={100}
            disabled={isResetting || isComplete}
            value={confirmPassword}
            onChange={(event) => onConfirmPasswordChange(event.target.value)}
            placeholder="Repite la contraseña"
            className={inputClassName}
            aria-invalid={Boolean(confirmationError)}
            aria-describedby={confirmationError ? "recovery-confirm-error" : undefined}
          />
            <LockKeyhole className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-brand-text-muted" aria-hidden="true" />
          </div>
          {confirmationError ? (
            <p id="recovery-confirm-error" role="alert" className="mt-2 text-xs text-brand-danger">
              {confirmationError}
            </p>
          ) : null}
        </div>

        <ul id="recovery-password-requirements" aria-live="polite" className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
          {rules.map((rule) => {
            const isMet = requirements[rule.id];
            const Icon = isMet ? CheckCircle2 : Circle;
            return (
              <li key={rule.id} className={`flex items-start gap-2 text-xs leading-5 ${isMet ? "text-brand-success" : "text-brand-text-muted"}`}>
                <Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span><span className="sr-only">{isMet ? "Cumplido: " : "Pendiente: "}</span>{rule.label}</span>
              </li>
            );
          })}
        </ul>

        {resetError ? (
          <p id="recovery-reset-error" role="alert" className="rounded-md bg-brand-danger-soft px-4 py-3 text-sm leading-6 text-brand-danger">
            {resetError}
          </p>
        ) : null}

        <div className="pt-1">
          <button
            type="submit"
            disabled={!canSubmit || isResetting || isComplete}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-brand-primary px-6 py-3 text-center text-sm font-semibold text-brand-text-claro transition-colors hover:bg-brand-primary-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isResetting ? "Actualizando contraseña..." : "Actualizar contraseña"}
          </button>
        </div>
      </form>
    </>
  );
}
