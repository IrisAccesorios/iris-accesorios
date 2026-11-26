"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { changePasswordSchema, type ChangePasswordForm } from "../schemas/change-password.schema";
import { Check, Eye, EyeOff } from "lucide-react";
import { takeTemporaryLoginPassword } from "@/features/auth/lib/temporary-login-password";

import AuthImagePanel from "./AuthImagePanel";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { useAuth } from "@/contexts/AuthContext";
import { getFirstAllowedRoute, getRouteAccess } from "@/constants/route-permissions";
import { changePassword } from "@/features/auth/services/change-password.service";

import SuccessAlert from "./SuccessAlert";

export default function ChangePasswordPage() {
  const [showSuccess, setShowSuccess] = useState(false);
  const [visiblePasswords, setVisiblePasswords] = useState<Record<keyof ChangePasswordForm, boolean>>({
    temporaryPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  const passwordToggle = (field: keyof ChangePasswordForm, label: string) => (
    <button
      type="button"
      aria-label={`${visiblePasswords[field] ? "Ocultar" : "Mostrar"} ${label}`}
      aria-pressed={visiblePasswords[field]}
      onClick={() => setVisiblePasswords((current) => ({ ...current, [field]: !current[field] }))}
      className="rounded p-1 text-brand-primary focus-visible:outline-2 focus-visible:outline-brand-primary"
    >
      {visiblePasswords[field] ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
    </button>
  );
  const [requestError, setRequestError] = useState<
    string | null
  >(null);

  const router = useRouter();
  const {
    user,
    isAuthenticated,
    isInitializing,
    mustChangePassword,
  } = useAuth();

  const {
    register,
    control,
    setValue,
    reset,
    handleSubmit,
    formState: {
      errors,
      isSubmitting,
      isValid,
    },
  } = useForm<ChangePasswordForm>({
    resolver: zodResolver(changePasswordSchema),
    mode: "onChange",
    defaultValues: {
      temporaryPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  useEffect(() => {
    const temporaryPassword = takeTemporaryLoginPassword();
    if (temporaryPassword) {
      setValue("temporaryPassword", temporaryPassword, { shouldValidate: true });
    }
  }, [setValue]);

  useEffect(() => {
    if (isInitializing) {
      return;
    }

    if (!isAuthenticated || !user) {
      router.replace("/login");
      return;
    }

    if (!mustChangePassword) {
      const destination = getFirstAllowedRoute(getRouteAccess(user)) ?? "/";

      router.replace(destination);
    }
  }, [
    isAuthenticated,
    isInitializing,
    mustChangePassword,
    router,
    user,
  ]);

  const password =
    useWatch({
      control,
      name: "newPassword",
    }) ?? "";

  const passwordRules = {
    minLength: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
  };

  const onSubmit = async (
    data: ChangePasswordForm,
  ): Promise<void> => {
    setRequestError(null);

    try {
      await changePassword({
        currentPassword: data.temporaryPassword,
        newPassword: data.newPassword,
      });

      reset();
      setShowSuccess(true);
    } catch (error) {
      setRequestError(
        error instanceof Error
          ? error.message
          : "No fue posible cambiar la contraseña.",
      );
    }
  };

  if (
    isInitializing ||
    !isAuthenticated ||
    !user ||
    !mustChangePassword
  ) {
    return (
      <main
        className="grid min-h-screen place-items-center bg-white"
        role="status"
      >
        <p className="text-sm text-[#4A4A4A]">
          Validando sesión...
        </p>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-white px-5 sm:px-8 lg:px-12">
      <div className="mx-auto grid min-h-dvh w-full max-w-[1200px] items-center gap-8 py-8 lg:grid-cols-2 lg:gap-12">
        <section className="flex min-w-0 items-center justify-center">
          <div className="w-full max-w-[420px]">
            <h1 className="text-2xl font-bold leading-tight tracking-tight text-slate-900 sm:text-[28px]">
              Crea una nueva contraseña
            </h1>

            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              Por seguridad, debes cambiar tu contraseña temporal antes de acceder
            </p>

            <form
              className="mt-5 flex flex-col gap-4"
              onSubmit={handleSubmit(onSubmit)}
              noValidate
            >
              <div className="flex w-full flex-col gap-3 [&_label]:mb-1 [&_label+div]:h-11">
                <Input
                  label="Contraseña temporal actual"
                  type={visiblePasswords.temporaryPassword ? "text" : "password"}
                  icon={passwordToggle("temporaryPassword", "contraseña temporal actual")}
                  autoComplete="current-password"
                  error={Boolean(errors.temporaryPassword)}
                  errorMessage={errors.temporaryPassword?.message}
                  {...register("temporaryPassword")}
                />

                <Input
                  id="newPassword"
                  label="Nueva contraseña"
                  type={visiblePasswords.newPassword ? "text" : "password"}
                  icon={passwordToggle("newPassword", "nueva contraseña")}
                  autoComplete="new-password"
                  error={Boolean(errors.newPassword)}
                  errorMessage={errors.newPassword?.message}
                  {...register("newPassword")}
                />

                <Input
                  id="confirmPassword"
                  label="Confirmar nueva contraseña"
                  type={visiblePasswords.confirmPassword ? "text" : "password"}
                  icon={passwordToggle("confirmPassword", "confirmación de contraseña")}
                  autoComplete="new-password"
                  error={Boolean(errors.confirmPassword)}
                  errorMessage={errors.confirmPassword?.message}
                  {...register("confirmPassword")}
                />

                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="mb-2 text-xs font-semibold text-slate-700">Tu nueva contraseña debe incluir:</p>
                  <ul className="grid gap-x-3 gap-y-1.5 sm:grid-cols-2">
                    {([
                      ["minLength", "Mínimo 8 caracteres"],
                      ["uppercase", "Una letra mayúscula"],
                      ["lowercase", "Una letra minúscula"],
                      ["number", "Un número"],
                      ["symbol", "Un símbolo"],
                    ] as const).map(([rule, label]) => (
                      <li key={rule} className={`flex items-center gap-2 text-xs ${passwordRules[rule] ? "text-emerald-700" : "text-slate-500"}`}>
                        <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${passwordRules[rule] ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300"}`}>
                          {passwordRules[rule] && <Check size={11} aria-hidden="true" />}
                        </span>
                        <span className="sr-only">{passwordRules[rule] ? "Cumplido: " : "Pendiente: "}</span>{label}
                      </li>
                    ))}
                  </ul>
                </div>

                {requestError && (
                  <p
                    role="alert"
                    className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                  >
                    {requestError}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                loading={isSubmitting}
                disabled={!isValid || isSubmitting}
                className="w-full text-sm font-semibold text-brand-text-claro disabled:opacity-50"
              >
                Cambiar contraseña y acceder
              </Button>
            </form>
          </div>
        </section>

        <AuthImagePanel />
      </div>

      <SuccessAlert
        open={showSuccess}
        onClose={() => setShowSuccess(false)}
        title="¡Contraseña actualizada!"
        message="Se guardó su contraseña correctamente."
        buttonText="Aceptar"
      />
    </main>
  );
}
