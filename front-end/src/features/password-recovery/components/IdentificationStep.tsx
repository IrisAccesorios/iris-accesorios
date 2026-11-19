"use client";

import { Mail } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

type IdentificationStepProps = {
  email: string;
  emailError: string;
  loading: boolean;
  requestError: string;
  onEmailChange: (email: string) => void;
  onSubmit: () => void;
};

const inputClassName =
  "h-12 w-full min-w-0 rounded-lg border border-brand-border bg-brand-surface pl-11 pr-4 text-sm text-brand-text-oscuro outline-none transition placeholder:text-brand-text-muted focus:border-brand-primary focus:ring-4 focus:ring-brand-primary/10 aria-invalid:border-brand-danger aria-invalid:focus:ring-brand-danger/10";
const primaryButtonClassName =
  "inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-brand-primary px-6 py-3 text-center text-sm font-semibold text-brand-text-claro transition-colors hover:bg-brand-primary-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20 disabled:cursor-not-allowed disabled:opacity-60";
const secondaryButtonClassName =
  "inline-flex min-h-11 w-full items-center justify-center rounded-md text-center text-sm font-medium text-brand-primary hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20";

export default function IdentificationStep({
  email,
  emailError,
  loading,
  requestError,
  onEmailChange,
  onSubmit,
}: IdentificationStepProps) {
  const emailInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (emailError) emailInputRef.current?.focus();
  }, [emailError]);

  return (
    <>
      <p id="recovery-step-description" className="text-sm leading-6 text-brand-text-oscuro wrap-anywhere">
        Ingresa tu correo electrónico registrado y te enviaremos un código de verificación de 6 dígitos.
      </p>

      <form
        className="mt-3 space-y-3"
        aria-labelledby="recovery-step-title"
        aria-describedby="recovery-step-description"
        aria-busy={loading}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div>
          <label htmlFor="recovery-email" className="mb-2 block text-sm font-medium text-brand-text-oscuro">
            Correo electrónico
          </label>
          <div className="relative">
            <input
              id="recovery-email"
              ref={emailInputRef}
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => onEmailChange(event.target.value)}
              placeholder="tu@correo.com"
              className={inputClassName}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? "recovery-email-error recovery-email-hint" : "recovery-email-hint"}
            />
            <Mail className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-brand-text-muted" aria-hidden="true" />
          </div>
          <p id="recovery-email-hint" className="mt-2 text-xs leading-5 text-brand-text-muted">
            Revisa también tu carpeta de spam
          </p>
          {emailError ? (
            <p id="recovery-email-error" role="alert" className="mt-2 text-xs text-brand-danger">
              {emailError}
            </p>
          ) : null}
        </div>

        {requestError ? (
          <p role="alert" className="rounded-md bg-brand-danger-soft px-4 py-3 text-sm leading-6 text-brand-danger">
            {requestError}
          </p>
        ) : null}

        <div className="flex flex-col gap-1">
          <button type="submit" disabled={loading} className={primaryButtonClassName}>
            {loading ? "Enviando código..." : "Enviar código"}
          </button>
          <Link href="/login" className={secondaryButtonClassName}>
            ← Volver a inicio de sesión
          </Link>
        </div>
      </form>
    </>
  );
}
