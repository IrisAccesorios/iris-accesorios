"use client";

import { useEffect, useRef } from "react";
import RecoveryFrame from "@/features/password-recovery/components/RecoveryFrame";
import IdentificationStep from "@/features/password-recovery/components/IdentificationStep";
import VerificationStep from "@/features/password-recovery/components/VerificationStep";
import NewPasswordStep from "@/features/password-recovery/components/NewPasswordStep";
import RecoverySuccessModal from "@/features/password-recovery/components/RecoverySuccessModal";
import { usePasswordRecovery } from "@/features/password-recovery/hooks/usePasswordRecovery";

const stepTitles = {
  identification: "Identifica tu cuenta",
  verification: "Verifica tu identidad",
  "new-password": "Elige una nueva contraseña",
} as const;

export default function PasswordRecoveryPage() {
  const {
    currentStep,
    values,
    emailError,
    requestLoading,
    requestError,
    requestRecoveryCode,
    recoveryMessage,
    countdown,
    resendLoading,
    resendError,
    resendRecoveryCode,
    verificationDigits,
    verificationError,
    isVerifying,
    verifyRecoveryCode,
    isVerificationCodeComplete,
    updateVerificationDigit,
    pasteVerificationCode,
    changeEmail,
    confirmationError,
    passwordRequirements,
    canUpdatePassword,
    isResetting,
    resetError,
    updatePassword,
    isRecoveryComplete,
    isSuccessModalOpen,
    closeSuccessModal,
    updateField,
    previousStep,
  } = usePasswordRecovery();
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [currentStep]);

  return (
    <>
      <RecoveryFrame currentStep={currentStep}>
          <h2
            id="recovery-step-title"
            ref={stepHeadingRef}
            tabIndex={-1}
            className="sr-only"
          >
            {stepTitles[currentStep]}
          </h2>

          {currentStep === "identification" ? (
            <IdentificationStep
              email={values.email}
              emailError={emailError}
              loading={requestLoading}
              requestError={requestError}
              onEmailChange={(email) => updateField("email", email)}
              onSubmit={requestRecoveryCode}
            />
          ) : currentStep === "verification" ? (
            <VerificationStep
              email={values.email}
              message={recoveryMessage}
              countdown={countdown}
              resendLoading={resendLoading}
              resendError={resendError}
              onResend={resendRecoveryCode}
              digits={verificationDigits}
              error={verificationError}
              canVerify={isVerificationCodeComplete}
              isVerifying={isVerifying}
              onDigitChange={updateVerificationDigit}
              onCodePaste={pasteVerificationCode}
              onChangeEmail={changeEmail}
              onBack={previousStep}
              onSubmit={verifyRecoveryCode}
            />
          ) : (
            <NewPasswordStep
              newPassword={values.newPassword}
              confirmPassword={values.confirmPassword}
              requirements={passwordRequirements}
              confirmationError={confirmationError}
              canSubmit={canUpdatePassword}
              isResetting={isResetting}
              isComplete={isRecoveryComplete}
              resetError={resetError}
              onNewPasswordChange={(password) => updateField("newPassword", password)}
              onConfirmPasswordChange={(password) => updateField("confirmPassword", password)}
              onSubmit={updatePassword}
            />
          )}
      </RecoveryFrame>
      <RecoverySuccessModal isOpen={isSuccessModalOpen} onClose={closeSuccessModal} />
    </>
  );
}
