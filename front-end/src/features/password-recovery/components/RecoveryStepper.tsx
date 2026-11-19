import { Check } from "lucide-react";
import {
  recoverySteps,
  type RecoveryStep,
} from "@/features/password-recovery/hooks/usePasswordRecovery";

type RecoveryStepperProps = {
  activeStep: RecoveryStep;
};

export default function RecoveryStepper({ activeStep }: RecoveryStepperProps) {
  const activeIndex = recoverySteps.findIndex((step) => step.id === activeStep);
  return (
    <ol
      aria-label="Pasos de recuperación de contraseña"
      className="grid w-full min-w-0 grid-cols-3"
    >
      {recoverySteps.map((step, index) => {
        const isActive = step.id === activeStep;
        const isComplete = index < activeIndex;

        return (
          <li
            key={step.id}
            aria-current={isActive ? "step" : undefined}
            className={`relative flex min-w-0 flex-col items-center gap-2 px-1 text-center before:absolute before:top-4 before:left-[calc(-50%+24px)] before:right-[calc(50%+24px)] before:h-px first:before:hidden ${
              index > 0 && index <= activeIndex ? "before:bg-brand-primary" : "before:bg-brand-border"
            } ${
              isActive || isComplete
                ? "font-semibold text-brand-primary"
                : "text-brand-text-muted"
            }`}
          >
            <span
              aria-hidden="true"
              className={`relative flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-medium ${
                isActive || isComplete
                  ? "border-brand-primary bg-brand-primary text-brand-text-claro"
                  : "border-brand-text-muted bg-brand-surface text-brand-text-oscuro"
              }`}
            >
              {isComplete ? <Check className="size-4" /> : index + 1}
            </span>
            {isComplete && <span className="sr-only">Completado</span>}
            <span className="min-w-0 text-xs leading-4 sm:text-sm sm:leading-5">
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
