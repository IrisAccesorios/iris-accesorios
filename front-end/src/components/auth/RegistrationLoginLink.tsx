"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { REGISTRATION_LOGIN_PATH } from "./registration-login-navigation";

export default function RegistrationLoginLink() {
  const router = useRouter();
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  return (
    <>
      <p className="mt-6 text-center text-sm text-brand-text-muted">
        ¿Ya tienes una cuenta?{" "}
        <button
          type="button"
          onClick={() => setIsConfirmOpen(true)}
          className="font-bold text-brand-primary underline decoration-transparent underline-offset-2 transition hover:text-brand-primary-hover hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
        >
          Inicia sesión
        </button>
      </p>
      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="¿Quieres ir al inicio de sesión?"
        description="El progreso no guardado del registro se perderá."
        confirmLabel="Ir al inicio de sesión"
        cancelLabel="Continuar registrándome"
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => router.push(REGISTRATION_LOGIN_PATH)}
      />
    </>
  );
}
