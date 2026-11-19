"use client";

import { useState } from "react";
import {
  evaluateRecoveryPasswordRequirements,
  validateRecoveryPasswords,
} from "../lib/recovery-validation";
import RecoveryFrame from "./RecoveryFrame";
import NewPasswordStep from "./NewPasswordStep";
import RecoverySuccessModal from "./RecoverySuccessModal";

export default function NewPasswordPreview() {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [success, setSuccess] = useState(false);
  const canSubmit = validateRecoveryPasswords(password, confirmation);

  return (
    <>
      <RecoveryFrame currentStep="new-password">
        <h2 id="recovery-step-title" className="sr-only">Elige una nueva contraseña</h2>
        <p role="status" className="mb-3 text-xs text-brand-text-muted">
          Vista previa de desarrollo. Usa datos ficticios para probar el diseño.
        </p>
        <NewPasswordStep
          newPassword={password}
          confirmPassword={confirmation}
          requirements={evaluateRecoveryPasswordRequirements(password)}
          confirmationError={confirmation && password !== confirmation ? "Las contraseñas no coinciden." : ""}
          canSubmit={canSubmit}
          isResetting={false}
          isComplete={success}
          resetError=""
          onNewPasswordChange={setPassword}
          onConfirmPasswordChange={setConfirmation}
          onSubmit={() => {
            if (!canSubmit) return;
            setPassword("");
            setConfirmation("");
            setSuccess(true);
          }}
        />
      </RecoveryFrame>
      <RecoverySuccessModal isOpen={success} onClose={() => setSuccess(false)} />
    </>
  );
}
