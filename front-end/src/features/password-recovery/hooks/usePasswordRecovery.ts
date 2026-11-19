"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import {
  VERIFICATION_CODE_LENGTH,
  evaluateRecoveryPasswordRequirements,
  validateRecoveryEmail,
  validateRecoveryPasswords,
  validateVerificationCode,
} from "@/features/password-recovery/lib/recovery-validation";
import { getRecoveryErrorMessage, getResetPasswordFailure, getVerificationErrorMessage, requestCode, resendCode, resetPassword, verifyCode } from "@/features/password-recovery/password-recovery.service";
import type { RecoveryAuthorization } from "@/features/password-recovery/password-recovery.types";

export const recoverySteps = [
  { id: "identification", label: "Identificación" },
  { id: "verification", label: "Verificación" },
  { id: "new-password", label: "Nueva contraseña" },
] as const;

export type RecoveryStep = (typeof recoverySteps)[number]["id"];

type RecoveryValues = {
  email: string;
  newPassword: string;
  confirmPassword: string;
};

type PendingAttempt = {
  id: number;
  epoch: number;
  controller: AbortController;
};

const initialValues: RecoveryValues = { email: "", newPassword: "", confirmPassword: "" };

function emptyVerificationDigits() {
  return Array.from({ length: VERIFICATION_CODE_LENGTH }, () => "");
}

export function usePasswordRecovery() {
  const router = useRouter();
  const routerRef = useRef(router);
  const [currentStep, setCurrentStep] = useState<RecoveryStep>("identification");
  const [values, setValues] = useState(initialValues);
  const [emailError, setEmailError] = useState("");
  const [verificationDigits, setVerificationDigits] = useState(emptyVerificationDigits);
  const [verificationError, setVerificationError] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [authorization, setAuthorization] = useState<RecoveryAuthorization | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetConfirmationError, setResetConfirmationError] = useState("");
  const [isRecoveryComplete, setIsRecoveryComplete] = useState(false);
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const [requestLoading, setRequestLoading] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [resendLoading, setResendLoading] = useState(false);
  const [resendError, setResendError] = useState("");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [countdown, setCountdown] = useState(0);
  const stepRef = useRef<RecoveryStep>("identification");
  const epochRef = useRef(0);
  const attemptIdRef = useRef(0);
  const pendingAttemptRef = useRef<PendingAttempt | null>(null);
  const countdownRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completionRef = useRef(false);

  const verificationCode = verificationDigits.join("");
  const isVerificationCodeComplete = validateVerificationCode(verificationCode);
  const passwordRequirements = evaluateRecoveryPasswordRequirements(values.newPassword);
  const canUpdatePassword = Boolean(authorization?.resetAuthorization) && !isResetting && !isRecoveryComplete && validateRecoveryPasswords(values.newPassword, values.confirmPassword);
  const confirmationError = values.confirmPassword.length > 0 && values.newPassword !== values.confirmPassword
    ? "Las contraseñas no coinciden."
    : resetConfirmationError;

  function setStep(step: RecoveryStep) {
    stepRef.current = step;
    setCurrentStep(step);
  }

  function stopCountdown() {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    countdownRef.current = 0;
    setCountdown(0);
  }

  function startCountdown() {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    countdownRef.current = 60;
    setCountdown(60);
  }

  function cancelPendingAttempt() {
    epochRef.current += 1;
    pendingAttemptRef.current?.controller.abort();
    pendingAttemptRef.current = null;
    setRequestLoading(false);
    setResendLoading(false);
    setIsVerifying(false);
    setIsResetting(false);
    setAuthorization(null);
    setIsRecoveryComplete(false);
    completionRef.current = false;
    setIsSuccessModalOpen(false);
    if (redirectTimerRef.current !== null) clearTimeout(redirectTimerRef.current);
    redirectTimerRef.current = null;
  }

  function beginAttempt(): PendingAttempt {
    const attempt = { id: ++attemptIdRef.current, epoch: epochRef.current, controller: new AbortController() };
    pendingAttemptRef.current = attempt;
    return attempt;
  }

  function isCurrentAttempt(attempt: PendingAttempt) {
    return pendingAttemptRef.current === attempt && epochRef.current === attempt.epoch;
  }

  useEffect(() => {
    if (currentStep !== "verification" || countdown <= 0) return;
    const epoch = epochRef.current;
    const timer = setTimeout(() => {
      if (epoch !== epochRef.current) return;
      timerRef.current = null;
      const remaining = Math.max(0, countdownRef.current - 1);
      countdownRef.current = remaining;
      setCountdown(remaining);
    }, 1000);
    timerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (timerRef.current === timer) timerRef.current = null;
    };
  }, [currentStep, countdown]);

  useEffect(() => () => {
    epochRef.current += 1;
    pendingAttemptRef.current?.controller.abort();
    pendingAttemptRef.current = null;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (redirectTimerRef.current !== null) clearTimeout(redirectTimerRef.current);
    redirectTimerRef.current = null;
  }, []);

  useEffect(() => { routerRef.current = router; }, [router]);

  useEffect(() => {
    if (!isRecoveryComplete) return;
    const epoch = epochRef.current;
    const timer = setTimeout(() => {
      redirectTimerRef.current = null;
      if (epoch === epochRef.current) routerRef.current.push("/login");
    }, 3000);
    redirectTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (redirectTimerRef.current === timer) redirectTimerRef.current = null;
    };
  }, [isRecoveryComplete]);

  function clearVerificationCode() {
    setVerificationDigits(emptyVerificationDigits());
    setVerificationError("");
  }

  function updateVerificationDigit(index: number, value: string): number | null {
    if (pendingAttemptRef.current) return null;
    if (!Number.isInteger(index) || index < 0 || index >= VERIFICATION_CODE_LENGTH) return null;
    const digit = value.replace(/\D/g, "").slice(-1);
    setVerificationDigits((current) => current.map((item, position) => position === index ? digit : item));
    setVerificationError("");
    return digit ? Math.min(index + 1, VERIFICATION_CODE_LENGTH - 1) : index;
  }

  function pasteVerificationCode(value: string): number | null {
    if (pendingAttemptRef.current) return null;
    const code = value.replace(/\D/g, "").slice(0, VERIFICATION_CODE_LENGTH);
    if (!code) return null;
    setVerificationDigits(Array.from({ length: VERIFICATION_CODE_LENGTH }, (_, index) => code[index] ?? ""));
    setVerificationError("");
    return Math.min(code.length, VERIFICATION_CODE_LENGTH - 1);
  }

  function updateField(field: keyof RecoveryValues, value: string) {
    if (field !== "email" && (pendingAttemptRef.current || completionRef.current)) return;
    setResetError("");
    setResetConfirmationError("");
    if (field === "email") {
      cancelPendingAttempt();
      stopCountdown();
      clearVerificationCode();
      setEmailError("");
      setRequestError("");
      setResendError("");
      setRecoveryMessage("");
    }
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function requestRecoveryCode() {
    if (stepRef.current !== "identification" || pendingAttemptRef.current) return;
    const validation = validateRecoveryEmail(values.email);
    setRequestError("");
    if (!validation.valid) {
      setEmailError(validation.error);
      return;
    }
    setEmailError("");
    setValues((current) => ({ ...current, email: validation.email }));
    const attempt = beginAttempt();
    setRequestLoading(true);
    try {
      const response = await requestCode(validation.email, attempt.controller.signal);
      if (!isCurrentAttempt(attempt)) return;
      setRecoveryMessage(response.data.message);
      clearVerificationCode();
      startCountdown();
      setStep("verification");
    } catch (error: unknown) {
      if (isCurrentAttempt(attempt)) setRequestError(getRecoveryErrorMessage(error));
    } finally {
      if (isCurrentAttempt(attempt)) {
        pendingAttemptRef.current = null;
        setRequestLoading(false);
      }
    }
  }

  async function resendRecoveryCode() {
    if (stepRef.current !== "verification" || countdownRef.current > 0 || pendingAttemptRef.current) return;
    setAuthorization(null);
    const attempt = beginAttempt();
    setResendError("");
    setVerificationError("");
    setResendLoading(true);
    try {
      const response = await resendCode(values.email, attempt.controller.signal);
      if (!isCurrentAttempt(attempt)) return;
      setRecoveryMessage(response.data.message);
      clearVerificationCode();
      startCountdown();
    } catch (error: unknown) {
      if (isCurrentAttempt(attempt)) setResendError(getRecoveryErrorMessage(error));
    } finally {
      if (isCurrentAttempt(attempt)) {
        pendingAttemptRef.current = null;
        setResendLoading(false);
      }
    }
  }

  async function verifyRecoveryCode() {
    if (stepRef.current !== "verification" || pendingAttemptRef.current) return;
    setResendError("");
    if (!isVerificationCodeComplete) {
      setVerificationError("El código ingresado no es válido.");
      return;
    }
    setVerificationError("");
    setAuthorization(null);
    const attempt = beginAttempt();
    setIsVerifying(true);
    try {
      const response = await verifyCode(values.email, verificationCode, attempt.controller.signal);
      if (!isCurrentAttempt(attempt)) return;
      setAuthorization(response.data);
      clearVerificationCode();
      stopCountdown();
      setResendError("");
      setRecoveryMessage("");
      setStep("new-password");
      setValues((current) => ({ ...current, newPassword: "", confirmPassword: "" }));
    } catch (error: unknown) {
      if (isCurrentAttempt(attempt)) setVerificationError(getVerificationErrorMessage(error));
    } finally {
      if (isCurrentAttempt(attempt)) {
        pendingAttemptRef.current = null;
        setIsVerifying(false);
      }
    }
  }

  async function updatePassword() {
    if (stepRef.current !== "new-password" || pendingAttemptRef.current || completionRef.current) return;
    if (!authorization?.resetAuthorization) {
      restart(values.email);
      setRequestError("Solicita un nuevo código para recuperar tu contraseña.");
      return;
    }
    if (!validateRecoveryPasswords(values.newPassword, values.confirmPassword)) return;
    setResetError("");
    setResetConfirmationError("");
    const attempt = beginAttempt();
    setIsResetting(true);
    try {
      await resetPassword(authorization.resetAuthorization, values.newPassword, values.confirmPassword, attempt.controller.signal);
      if (!isCurrentAttempt(attempt)) return;
      completionRef.current = true;
      setValues((current) => ({ ...current, newPassword: "", confirmPassword: "" }));
      setAuthorization(null);
      clearVerificationCode();
      stopCountdown();
      setRequestError("");
      setResendError("");
      setRecoveryMessage("");
      setIsRecoveryComplete(true);
      setIsSuccessModalOpen(true);
    } catch (error: unknown) {
      if (!isCurrentAttempt(attempt)) return;
      const failure = getResetPasswordFailure(error);
      if (failure.kind === "authorization") {
        restart(values.email);
        setRequestError(failure.message);
      } else if (failure.kind === "confirmation") {
        setResetConfirmationError(failure.message);
      } else {
        setResetError(failure.message);
      }
    } finally {
      if (isCurrentAttempt(attempt)) {
        pendingAttemptRef.current = null;
        setIsResetting(false);
      }
    }
  }

  function closeSuccessModal() {
    setIsSuccessModalOpen(false);
  }

  function nextStep() {
    if (currentStep === "identification") return requestRecoveryCode();
    if (currentStep === "verification") return verifyRecoveryCode();
    return updatePassword();
  }

  function previousStep() {
    cancelPendingAttempt();
    stopCountdown();
    if (currentStep === "verification") {
      clearVerificationCode();
      setRecoveryMessage("");
    }
    setStep(currentStep === "new-password" ? "verification" : "identification");
    setValues((current) => ({ ...current, newPassword: "", confirmPassword: "" }));
    setRequestError("");
    setResendError("");
    setEmailError("");
    setResetError("");
    setResetConfirmationError("");
  }

  function restart(email = "") {
    cancelPendingAttempt();
    stopCountdown();
    setStep("identification");
    setValues({ ...initialValues, email });
    clearVerificationCode();
    setEmailError("");
    setRequestError("");
    setResendError("");
    setRecoveryMessage("");
    setResetError("");
    setResetConfirmationError("");
  }

  function changeEmail() {
    restart();
  }

  return {
    currentStep,
    values: { ...values, verificationCode },
    emailError,
    verificationDigits,
    verificationError,
    isVerifying,
    verifyRecoveryCode,
    resetAuthorization: authorization?.resetAuthorization ?? null,
    expiresIn: authorization?.expiresIn ?? null,
    isVerificationCodeComplete,
    updateVerificationDigit,
    pasteVerificationCode,
    clearVerificationCode,
    changeEmail,
    requestLoading,
    requestError,
    requestRecoveryCode,
    resendLoading,
    resendError,
    resendRecoveryCode,
    recoveryMessage,
    countdown,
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
    nextStep,
    previousStep,
    restart,
  };
}
