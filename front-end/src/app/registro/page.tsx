"use client";

import { BenefitsBar } from "@/components/layout/BenefitsBar";
import { AuthIllustrationPanel } from "@/components/auth/AuthIllustrationPanel";
import { normalizeAuthError } from "@/lib/auth-error";
import { ApiRequestError } from "@/lib/api-client";
import LegalAcceptanceFields from "@/features/legal-acceptance/LegalAcceptanceFields";
import { LEGAL_DOCUMENT_TYPES, type AcceptedLegalVersions } from "@/features/legal-acceptance/legal-acceptance";
import { createLegalDraft } from "@/features/legal-acceptance/legal-navigation";
import { useLegalAcceptances } from "@/features/legal-acceptance/useLegalAcceptances";
import { hasActiveSession, saveAuthSession } from "@/lib/auth-session";
import {
  registrationPasswordRequirements,
  registerFormSchema,
} from "@/lib/validations/auth.schemas";
import { registerUser } from "@/services/auth/auth.service";
import { locationsService } from "@/services/locations/locations.service";
import type { RegisterFormValues, RegisterRequest } from "@/types/auth/auth.types";
import type { Department, District } from "@/types/locations/location.types";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Eye, EyeOff, Mail } from "lucide-react";
import Link from "next/link";
import BrandLogo from "@/components/layout/BrandLogo";
import RegistrationLoginLink from "@/components/auth/RegistrationLoginLink";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";

const steps = ["Información personal", "Credenciales", "Dirección"] as const;
const stepFields: Array<Array<keyof RegisterFormValues>> = [
  ["fullName", "dui", "phone"],
  ["email", "password"],
  ["departmentId", "districtId", "city", "addressLine"],
];

const initialValues: RegisterFormValues = {
  fullName: "",
  dui: "",
  phone: "",
  email: "",
  password: "",
  departmentId: null,
  districtId: null,
  city: "",
  addressLine: "",
};

type RegistrationDetails = Omit<RegisterFormValues, "password" | "dui">;
type RegistrationDraft = { step: number; details: RegistrationDetails; accepted: AcceptedLegalVersions };
const legalDraft = createLegalDraft<RegistrationDraft>();

function getRegistrationDetails(values: RegisterFormValues): RegistrationDetails {
  const { fullName, phone, email, departmentId, districtId, city, addressLine } = values;
  return { fullName, phone, email, departmentId, districtId, city, addressLine };
}

const inputClass =
  "h-12 w-full rounded-lg border border-slate-200 bg-brand-surface-muted px-4 text-sm text-brand-text-oscuro outline-none transition placeholder:text-[#8d8d93] focus:border-brand-primary focus:bg-white focus:ring-4 focus:ring-brand-primary/10 aria-invalid:border-red-500";
const buttonClass =
  "inline-flex h-11 min-w-28 items-center justify-center rounded-md px-5 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-primary/20 disabled:cursor-not-allowed disabled:opacity-60";

function formatDui(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 9);
  return digits.length > 8 ? `${digits.slice(0, 8)}-${digits.slice(8)}` : digits;
}

function ErrorText({ message }: { message?: string }) {
  return message ? <p className="mt-1.5 text-xs font-medium text-red-600">{message}</p> : null;
}

export default function RegistroPage() {
  const [initial, setInitial] = useState<{ draft?: RegistrationDraft }>();
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setInitial({ draft: legalDraft.take("registro") });
    });
    return () => { active = false; };
  }, []);

  return initial ? <RegistrationForm draft={initial.draft} /> : <section className="min-h-screen bg-brand-background" aria-busy="true" />;
}

function RegistrationForm({ draft }: { draft?: RegistrationDraft }) {
  const router = useRouter();
  const [step, setStep] = useState(draft?.step ?? 0);
  const [showPassword, setShowPassword] = useState(false);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [reviewData, setReviewData] = useState<RegistrationDetails | null>(draft?.details ?? null);
  const [needsCredentials, setNeedsCredentials] = useState(Boolean(draft));
  const legal = useLegalAcceptances(LEGAL_DOCUMENT_TYPES, reviewData !== null, draft?.accepted);

  const {
    control,
    register,
    handleSubmit,
    getValues,
    setError,
    setValue,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { ...initialValues, ...draft?.details },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  const departmentId = useWatch({ control, name: "departmentId" });
  const password = useWatch({ control, name: "password" }) ?? "";
  const dui = useWatch({ control, name: "dui" });

  useEffect(() => {
    const controller = new AbortController();
    setCatalogError("");
    locationsService
      .getDepartments(controller.signal)
      .then((items) => {
        setDepartments(items);
        setCatalogError("");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCatalogError("No pudimos cargar los departamentos.");
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    setDistricts([]);
    if (!departmentId) return;

    const controller = new AbortController();
    setCatalogError("");
    locationsService
      .getDistricts(departmentId, controller.signal)
      .then((items) => {
        setDistricts(items);
        setCatalogError("");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCatalogError("No pudimos cargar los distritos.");
        }
      });
    return () => controller.abort();
  }, [departmentId]);

  const advance = async () => {
    const valid = await trigger(stepFields[step], { shouldFocus: true });
    if (valid) setStep((current) => Math.min(current + 1, 2));
  };

  const openReview = async () => {
    const valid = await trigger(stepFields[2], { shouldFocus: true });

    if (valid) {
      setSubmitError("");
      setReviewData(getRegistrationDetails(getValues()));
    }
  };

  const submitRegistration = async (values: RegisterFormValues) => {
    if (!legal.ready) return;
    setSubmitError("");
    const request: RegisterRequest = {
      ...values,
      legalAcceptances: legal.acceptances,
      departmentId: values.departmentId as number,
      districtId: values.districtId as number,
      phone: values.phone.replace(/\D/g, "").slice(-8),
    };

    try {
      const response = await registerUser(request);
      saveAuthSession(response.data);

      if (!hasActiveSession()) {
        setSubmitError(
          "La cuenta fue creada, pero no se pudo iniciar la sesión automáticamente. Inicia sesión para continuar.",
        );
        return;
      }

      sessionStorage.setItem("woden_registration_success", "1");
      router.replace("/cuenta");
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "LEGAL_DOCUMENT_VERSION_CHANGED") {
        legal.reload();
        setSubmitError("Se actualizaron los documentos legales. Revisa los cambios y confirma la nueva versión.");
        return;
      }
      const normalized = normalizeAuthError(error);
      normalized.fields.forEach((field) =>
        setError(field, { type: "server", message: normalized.message }),
      );
      setSubmitError(normalized.message);
    }
  };

  const reviewDepartment = departments.find(
    (item) => item.id === reviewData?.departmentId,
  )?.name;
  const reviewDistrict = districts.find(
    (item) => item.id === reviewData?.districtId,
  )?.name;

  return (
    <section className="min-h-screen bg-brand-background">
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

          <div className="mt-5 grid min-h-[600px] overflow-hidden rounded-2xl border border-brand-border bg-brand-surface shadow-sm md:grid-cols-[minmax(0,1fr)_minmax(22rem,1.08fr)]">
            <div className="min-w-0 px-6 py-9 sm:px-10 lg:px-12">

      {reviewData ? (
        <main className="mx-auto flex h-full w-full max-w-xl flex-col justify-center py-4">
          <p className="text-sm font-semibold text-brand-primary">
            Revisa antes de continuar
          </p>
          <h1 className="font-fredoka mt-2 text-3xl font-bold  text-[#4A4A4A] sm:text-4xl">
            Confirmación de datos
          </h1>
          <p className="mt-3 text-sm leading-6 text-brand-text-muted">
            Verifica que la información sea correcta antes de crear tu cuenta.
          </p>

          <dl className="mt-7 divide-y divide-brand-border overflow-hidden rounded-xl border border-brand-border bg-brand-surface-muted">
            {[
              ["Nombre completo", reviewData.fullName],
              ["DUI", dui || "Pendiente de ingresar"],
              ["Teléfono", reviewData.phone],
              ["Correo electrónico", reviewData.email],
              ["Departamento", reviewDepartment ?? "No disponible"],
              ["Distrito", reviewDistrict ?? "No disponible"],
              ["Ciudad", reviewData.city],
              ["Dirección", reviewData.addressLine],
            ].map(([label, value]) => (
              <div
                key={label}
                className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[140px_1fr] sm:gap-4"
              >
                <dt className="font-medium text-brand-text-muted">{label}</dt>
                <dd className="break-words font-semibold text-brand-text-oscuro">
                  {value}
                </dd>
              </div>
            ))}
          </dl>

          {needsCredentials && (
            <div className="mt-5 space-y-3">
              <p className="text-sm text-brand-text-muted">Vuelve a ingresar tu DUI y contraseña para confirmar el registro.</p>
              <Controller
                name="dui"
                control={control}
                render={({ field }) => (
                  <input {...field} onChange={(event) => field.onChange(formatDui(event.target.value))} className={inputClass} placeholder="DUI (12345678-9)" aria-label="DUI" inputMode="numeric" maxLength={10} />
                )}
              />
              <ErrorText message={errors.dui?.message} />
              <input {...register("password")} className={inputClass} placeholder="Contraseña" aria-label="Contraseña" type="password" autoComplete="new-password" />
              <ErrorText message={errors.password?.message} />
            </div>
          )}

          <div className="mt-5">
            <LegalAcceptanceFields
              legal={legal}
              disabled={isSubmitting}
              origin="registro"
              onOpenDocument={() => legalDraft.save("registro", {
                step,
                details: getRegistrationDetails(getValues()),
                accepted: legal.accepted,
              })}
            />
          </div>

          {submitError && (
            <p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-sm font-medium text-red-700">
              {submitError}
            </p>
          )}

          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setReviewData(null);
                setNeedsCredentials(false);
                setStep(0);
                setSubmitError("");
              }}
              className={`${buttonClass} w-full border border-brand-primary bg-white text-brand-primary hover:bg-brand-primary-soft sm:w-auto`}
            >
              Modificar datos
            </button>
            <button
              type="button"
              disabled={isSubmitting || !legal.ready}
              onClick={() => void handleSubmit(submitRegistration)()}
              className={`${buttonClass} w-full bg-brand-primary text-brand-text-claro shadow-sm hover:bg-brand-primary-hover sm:w-auto`}
            >
              {isSubmitting ? "Creando cuenta..." : "Crear cuenta"}
            </button>
          </div>
          <RegistrationLoginLink />
        </main>
      ) : (
        <>

      <nav
        className="w-full"
        aria-label="Progreso del registro"
      >
        <ol className="grid grid-cols-3 gap-3 sm:gap-10">
          {steps.map((label, index) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => index <= step && setStep(index)}
                disabled={index > step}
                className={`flex w-full items-center justify-center gap-2 border-b-2 px-1 pb-4 text-xs font-semibold transition sm:gap-3 sm:text-sm ${
                  index === step
                    ? "border-brand-primary text-brand-primary"
                    : "border-transparent text-slate-400"
                }`}
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs text-brand-text-claro ${index === step ? "bg-brand-primary" : "bg-slate-400"}`}>
                  {index + 1}
                </span>
                <span className="hidden sm:block">{label}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

        <main className="mx-auto w-full max-w-xl py-9">

          <form
            onSubmit={(event) => {
              if (step < 2) {
                event.preventDefault();
                void advance();
                return;
              }

              event.preventDefault();
              void openReview();
            }}
            noValidate
          >
        <h1 className="font-fredoka text-center text-3xl font-bold text-[#3f3f3f] sm:text-4xl">
  {step === 0 ? "Crea una cuenta" : step === 1 ? "Credenciales" : "Dirección"}
</h1>

            {step === 0 && (
              <div className="mt-7 space-y-4">
                <input {...register("fullName")} className={inputClass} placeholder="Nombre completo" autoComplete="name" />
                <ErrorText message={errors.fullName?.message} />
                <Controller
                  name="dui"
                  control={control}
                  render={({ field }) => (
                    <input {...field} onChange={(event) => field.onChange(formatDui(event.target.value))} className={inputClass} placeholder="DUI (12345678-9)" inputMode="numeric" maxLength={10} />
                  )}
                />
                <ErrorText message={errors.dui?.message} />
                <Controller
                  name="phone"
                  control={control}
                  render={({ field }) => (
                    <input
                      {...field}
                      onChange={(event) =>
                        field.onChange(
                          event.target.value.replace(/\D/g, "").slice(0, 8),
                        )
                      }
                      className={inputClass}
                      placeholder="Teléfono (8 dígitos)"
                      inputMode="numeric"
                      autoComplete="tel"
                      maxLength={8}
                    />
                  )}
                />
                <ErrorText message={errors.phone?.message} />
              </div>
            )}

            {step === 1 && (
              <div className="mt-7 space-y-4">
                <div className="relative">
                  <input {...register("email")} className={`${inputClass} pr-12`} placeholder="Correo electrónico" type="email" autoComplete="email" />
                  <Mail className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                </div>
                <ErrorText message={errors.email?.message} />
                <div className="relative">
                  <input {...register("password")} className={`${inputClass} pr-12`} placeholder="Contraseña" type={showPassword ? "text" : "password"} autoComplete="new-password" />
                  <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center text-slate-500 hover:text-brand-primary" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}>
                    {showPassword ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
                  </button>
                </div>
                <ErrorText message={errors.password?.message} />
                <div className="rounded-lg bg-slate-50 p-4">
                  <p className="text-xs font-bold text-[#4a4a4a]">La contraseña debe contener:</p>
                  <ul className="mt-2 space-y-1">
                    {registrationPasswordRequirements.map((requirement) => (
                      <li key={requirement.id} className={`flex items-center gap-2 text-xs ${requirement.isMet(password) ? "text-emerald-700" : "text-slate-500"}`}>
                        <CheckCircle2 className="h-4 w-4" /> {requirement.label}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="mt-7 space-y-4">
                <Controller name="departmentId" control={control} render={({ field }) => (
                  <select {...field} value={field.value ?? ""} onChange={(event) => {
                    field.onChange(event.target.value ? Number(event.target.value) : null);
                    setValue("districtId", null);
                  }} className={inputClass}>
                    <option value="">Selecciona un departamento</option>
                    {departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                )} />
                <ErrorText message={errors.departmentId?.message} />
                <Controller name="districtId" control={control} render={({ field }) => (
                  <select {...field} value={field.value ?? ""} onChange={(event) => field.onChange(event.target.value ? Number(event.target.value) : null)} className={inputClass} disabled={!departmentId}>
                    <option value="">Selecciona un distrito</option>
                    {districts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                )} />
                <ErrorText message={errors.districtId?.message} />
                <input {...register("city")} className={inputClass} placeholder="Ciudad" autoComplete="address-level2" />
                <ErrorText message={errors.city?.message} />
                <input {...register("addressLine")} className={inputClass} placeholder="Dirección completa" autoComplete="street-address" />
                <ErrorText message={errors.addressLine?.message} />
                {catalogError && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{catalogError}</p>}
              </div>
            )}

            {submitError && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-sm font-medium text-red-700">{submitError}</p>}

            <div className="mt-8 flex justify-end gap-3">
              {step > 0 && (
                <button type="button" onClick={() => setStep((current) => current - 1)} className={`${buttonClass} border border-brand-primary bg-white text-brand-primary hover:bg-brand-primary-soft`}>
                  Anterior
                </button>
              )}
              <button type="submit" disabled={isSubmitting} className={`${buttonClass} bg-brand-primary text-brand-text-claro shadow-sm hover:bg-brand-primary-hover`}>
                {step < 2 ? "Siguiente" : "Revisar datos"}
              </button>
            </div>
            <RegistrationLoginLink />
          </form>
        </main>
        </>
      )}
            </div>

            <aside className="hidden min-h-[600px] md:block">
              <AuthIllustrationPanel />
            </aside>
          </div>
        </div>
      </div>
    </section>
  );
}
