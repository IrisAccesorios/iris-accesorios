"use client";

import { normalizeAuthError } from "@/lib/auth-error";
import { hasActiveSession, saveAuthSession } from "@/lib/auth-session";
import { loginSchema } from "@/lib/validations/auth.schemas";
import { loginUser } from "@/services/auth/auth.service";
import type { LoginRequest } from "@/types/auth/auth.types";
import { zodResolver } from "@hookform/resolvers/zod";
import { BenefitsBar } from "@/components/layout/BenefitsBar";
import { AuthIllustrationPanel } from "@/components/auth/AuthIllustrationPanel";
import Link from "next/link";
import BrandLogo from "@/components/layout/BrandLogo";
import { CheckCircle2, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";

const initialFormData: LoginRequest = {
  email: "",
  password: "",
  rememberMe: false,
};

const inputClassName =
  "h-12 w-full rounded-lg border border-slate-200 bg-brand-surface-muted px-5 pr-12 text-sm text-brand-text-oscuro outline-none transition placeholder:text-[#8a8a8f] focus:border-brand-primary focus:bg-white focus:ring-4 focus:ring-brand-primary/10 aria-invalid:border-red-600 aria-invalid:focus:border-red-600 aria-invalid:focus:ring-red-600/10";
const primaryButtonClassName =
  "mx-auto flex h-12 w-full items-center justify-center rounded-md bg-brand-primary px-6 text-base font-bold text-brand-text-claro shadow-sm transition-colors hover:bg-brand-primary-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20 disabled:cursor-not-allowed disabled:opacity-60";

export default function LoginPage() {
  const router = useRouter();
  const [submitError, setSubmitError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const pendingLoginRequest = useRef<Promise<void> | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<LoginRequest>({
    resolver: zodResolver(loginSchema),
    defaultValues: initialFormData,
    mode: "onSubmit",
    reValidateMode: "onChange",
    shouldFocusError: true,
  });
  const password = useWatch({ control, name: "password" });
  const hasPassword = password.length > 0;

  useEffect(() => {
    if (hasActiveSession()) {
      router.replace("/cuenta");
    }
  }, [router]);

  const clearSubmitFeedback = () => {
    setSubmitError("");
    setSuccessMessage("");
  };

  const submitLogin = async (formData: LoginRequest) => {
    if (pendingLoginRequest.current) {
      return pendingLoginRequest.current;
    }

    setSubmitError("");
    setSuccessMessage("");

    const loginAttempt = loginUser(formData)
      .then(({ data }) => {
        saveAuthSession(data);
        reset(initialFormData);
        setSuccessMessage("Inicio de sesión exitoso. Preparando tu cuenta...");
        router.push("/cuenta");
      })
      .catch((error: unknown) => {
        const normalizedError = normalizeAuthError(error);

        setSubmitError(normalizedError.message);
      });

    pendingLoginRequest.current = loginAttempt;

    try {
      await loginAttempt;
    } finally {
      pendingLoginRequest.current = null;
    }
  };

  return (
    <section className="min-h-screen w-full overflow-x-hidden bg-brand-background">
      <BenefitsBar />

      <div className="px-5 py-8 sm:px-8 lg:py-10">
        <div className="mx-auto w-full max-w-[1120px]">
        <Link
          href="/"
          className="inline-block"
          aria-label="Ir al inicio de IRIS Accesorios"
        >
          <BrandLogo priority />
        </Link>

        <div className="mt-5 grid min-h-[560px] w-full overflow-hidden rounded-2xl border border-brand-border bg-brand-surface shadow-sm md:grid-cols-[minmax(0,1fr)_minmax(22rem,1.08fr)]">
          <div className="flex items-center justify-center px-6 py-12 sm:px-10 lg:px-14">
            <div className="w-full max-w-[390px]">
              <h1 className="font-fredoka text-center text-5xl leading-[3.08] font-bold text-[#404040] sm:text-[34px]">
                ¡Bienvenido de nuevo!
              </h1>

              <form
                className="mt-[18px]"
                onSubmit={(event) => void handleSubmit(submitLogin)(event)}
                noValidate
                aria-busy={isSubmitting}
              >
                <div>
                  <label htmlFor="email" className="sr-only">
                    Correo electrónico
                  </label>
                  <div className="relative">
                    <input
                      id="email"
                      type="email"
                      autoComplete="email"
                      placeholder="Correo electrónico"
                      {...register("email", { onChange: clearSubmitFeedback })}
                      className={inputClassName}
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={errors.email ? "email-error" : undefined}
                    />
                    <Mail
                      className="pointer-events-none absolute top-1/2 right-4 h-[18px] w-[18px] -translate-y-1/2 text-[#5f636b]"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </div>
                  {errors.email ? (
                    <p
                      id="email-error"
                      role="alert"
                      className="mt-1.5 px-1 text-xs text-red-600"
                    >
                      {errors.email.message}
                    </p>
                  ) : null}
                </div>

                <div className="mt-4">
                  <label htmlFor="password" className="sr-only">
                    Contraseña
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      type={hasPassword && showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Contraseña"
                      {...register("password", {
                        onChange: clearSubmitFeedback,
                      })}
                      className={inputClassName}
                      aria-invalid={Boolean(errors.password)}
                      aria-describedby={
                        errors.password ? "password-error" : undefined
                      }
                    />
                    {hasPassword ? <button
                      type="button"
                      onClick={() =>
                        setShowPassword((currentValue) => !currentValue)
                      }
                      className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-md text-[#5f636b] transition hover:text-brand-primary"
                      aria-label={
                        showPassword
                          ? "Ocultar contraseña"
                          : "Mostrar contraseña"
                      }
                      aria-pressed={showPassword}
                    >
                      {showPassword ? <EyeOff
                        className="h-[18px] w-[18px]"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      /> : <Eye
                        className="h-[18px] w-[18px]"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />}
                    </button> : <span className="pointer-events-none absolute inset-y-0 right-0 flex w-12 items-center justify-center text-[#5f636b]">
                      <LockKeyhole className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />
                    </span>}
                  </div>
                  {errors.password ? (
                    <p
                      id="password-error"
                      role="alert"
                      className="mt-1.5 px-1 text-xs text-red-600"
                    >
                      {errors.password.message}
                    </p>
                  ) : null}
                </div>

                <div className="mt-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    <input
                      id="rememberMe"
                      type="checkbox"
                      {...register("rememberMe")}
                      className="h-3.5 w-3.5 shrink-0 rounded-[2px] border-slate-300 accent-brand-primary"
                    />
                    <label
                      htmlFor="rememberMe"
                      className="whitespace-nowrap text-xs font-medium text-[#303030]"
                    >
                      Recordarme
                    </label>
                  </div>

                  <Link
                    href="/recuperar-contrasena"
                    className="rounded text-xs font-normal text-brand-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20"
                  >
                    ¿Olvidaste la contraseña?
                  </Link>
                </div>

                {submitError ? (
                  <p
                    role="alert"
                    className="mt-3 rounded-md bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
                  >
                    {submitError}
                  </p>
                ) : null}

                {successMessage ? (
                  <p
                    role="status"
                    className="mt-3 flex items-center gap-2 rounded-md bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {successMessage}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`${primaryButtonClassName} mt-5`}
                >
                  {isSubmitting ? "Iniciando sesión..." : "Iniciar sesión"}
                </button>

                <p
                  className="mt-7 text-center text-xs font-normal text-[#929292]"
                  aria-hidden="true"
                >
                  - o -
                </p>

                <p className="mt-5 text-center text-xs text-[#8b8b8b]">
                  ¿No tienes una cuenta?{" "}
                  <Link
                    href="/registro"
                    className="font-semibold text-brand-text-oscuro underline-offset-4 transition hover:text-brand-primary hover:underline"
                  >
                    Regístrate
                  </Link>
                </p>

                <button
                  type="button"
                  disabled
                  aria-label="Continuar con Google"
                  className="mx-auto mt-5 flex h-7 w-9 cursor-not-allowed items-center justify-center disabled:opacity-100"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-5 w-5"
                    aria-hidden="true"
                  >
                    <path
                      fill="#4285F4"
                      d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.91h5.38a4.6 4.6 0 0 1-2 3.02v2.54h3.24c1.9-1.75 2.98-4.33 2.98-7.4Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 22c2.7 0 4.97-.9 6.62-2.42l-3.24-2.5c-.9.6-2.04.96-3.38.96-2.61 0-4.82-1.76-5.61-4.13H3.05v2.58A10 10 0 0 0 12 22Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M6.39 13.91A6.01 6.01 0 0 1 6.08 12c0-.66.11-1.3.31-1.91V7.51H3.05A10 10 0 0 0 2 12c0 1.61.39 3.14 1.05 4.49l3.34-2.58Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.96c1.47 0 2.79.51 3.83 1.5l2.87-2.88A9.64 9.64 0 0 0 12 2a10 10 0 0 0-8.95 5.51l3.34 2.58C7.18 7.72 9.39 5.96 12 5.96Z"
                    />
                  </svg>
                  <span className="sr-only">Continuar con Google</span>
                </button>
              </form>
            </div>
          </div>

          <div className="hidden min-h-[560px] md:block">
            <AuthIllustrationPanel />
          </div>
        </div>
        </div>
      </div>
    </section>
  );
}
