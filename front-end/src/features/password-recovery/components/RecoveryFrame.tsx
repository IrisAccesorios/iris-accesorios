import type { ReactNode } from "react";
import { LockKeyhole, Shield, ShieldCheck } from "lucide-react";
import type { RecoveryStep } from "@/features/password-recovery/hooks/usePasswordRecovery";
import RecoveryStepper from "@/features/password-recovery/components/RecoveryStepper";

export default function RecoveryFrame({
  currentStep,
  children,
}: {
  currentStep: RecoveryStep;
  children: ReactNode;
}) {
  const Icon = currentStep === "verification" ? ShieldCheck : LockKeyhole;

  return (
    <section aria-labelledby="recovery-title" className="flex min-h-svh w-full items-center bg-brand-surface-muted font-heading">
      <div className="mx-auto w-full max-w-[600px] px-4 py-4 sm:px-6">
        <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary">
          <Icon className="size-5" aria-hidden="true" />
        </div>
        <h1 id="recovery-title" className="text-center text-xl leading-tight font-bold text-brand-text-oscuro sm:text-2xl">
          Recupera tu contraseña
        </h1>
        <p className="mt-1 text-center text-sm leading-5 text-brand-text-muted">
          Te guiamos en 3 pasos rápidos y seguros.
        </p>
        <div className="mx-auto mt-4 w-full max-w-md">
          <RecoveryStepper activeStep={currentStep} />
        </div>
        <section className="mt-4 w-full min-w-0 rounded-2xl border border-brand-border bg-brand-surface p-4 shadow-[0_8px_28px_rgba(25,30,75,0.07)] sm:p-6" aria-labelledby="recovery-step-title">
          {children}
        </section>
        <p className="mt-2 flex items-start justify-center gap-2 text-center text-xs leading-5 text-brand-text-muted">
          <Shield className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          Por seguridad, no confirmamos si un correo está registrado.
        </p>
      </div>
    </section>
  );
}
