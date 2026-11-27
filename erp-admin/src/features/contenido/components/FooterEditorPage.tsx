"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  getFooter,
  updateFooter,
} from "@/features/contenido/services/footer.service";
import type {
  FooterAdminData,
  FooterForm,
} from "@/features/contenido/types/footer.types";

const emptyForm: FooterForm = {
  address: "",
  email: "",
  phone: "",
  facebookUrl: "",
  instagramUrl: "",
  tiktokUrl: "",
  xUrl: "",
  description: "",
};

const FOOTER_PHONE_PREFIX = "+503";

function localFooterPhone(value: string): string {
  return value.trim().replace(/^\+503/, "").replace(/\D/g, "").slice(0, 8);
}

function formatLocalFooterPhone(digits: string): string {
  return digits.length > 4 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : digits;
}

function footerDataToForm(data: FooterAdminData): FooterForm {
  return {
    address: data.address ?? "",
    email: data.email ?? "",
    phone: localFooterPhone(data.phone ?? ""),
    facebookUrl: data.facebookUrl ?? "",
    instagramUrl: data.instagramUrl ?? "",
    tiktokUrl: data.tiktokUrl ?? "",
    xUrl: data.xUrl ?? "",
    description: data.description ?? "",
  };
}

export default function FooterPage() {
  const router = useRouter();
  const [form, setForm] = useState<FooterForm>(emptyForm);
  const [savedForm, setSavedForm] = useState<FooterForm>(emptyForm);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [showSavedMessage, setShowSavedMessage] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const hasPendingChanges =
    JSON.stringify(form) !== JSON.stringify(savedForm);

  useEffect(() => {
    let mounted = true;

    const loadFooter = async () => {
      try {
        setIsLoading(true);
        setErrorMessage("");

        const footer = await getFooter();

        if (!mounted) {
          return;
        }

        const loadedForm = footerDataToForm(footer);

        setForm(loadedForm);
        setSavedForm(loadedForm);
      } catch (error) {
        if (!mounted) {
          return;
        }

        setErrorMessage(
          error instanceof Error
            ? error.message
            : "No se pudo cargar la configuración del Footer.",
        );
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    };

    loadFooter();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasPendingChanges) {
        return;
      }

      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener(
      "beforeunload",
      handleBeforeUnload,
    );

    return () => {
      window.removeEventListener(
        "beforeunload",
        handleBeforeUnload,
      );
    };
  }, [hasPendingChanges]);

  const updateField = (
    field: keyof FooterForm,
    value: string,
  ) => {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));

    setShowSavedMessage(false);
    setErrorMessage("");
  };

  const validateSocialUrls = (): string | null => {
    const socialFields: Array<{
      label: string;
      value: string;
    }> = [
      {
        label: "Facebook",
        value: form.facebookUrl,
      },
      {
        label: "Instagram",
        value: form.instagramUrl,
      },
      {
        label: "TikTok",
        value: form.tiktokUrl,
      },
      {
        label: "X",
        value: form.xUrl,
      },
    ];

    for (const social of socialFields) {
      const value = social.value.trim();

      if (
        value !== "" &&
        !value.toLowerCase().startsWith("https://")
      ) {
        return `${social.label} debe utilizar una URL HTTPS.`;
      }
    }

    return null;
  };

  const handleCancel = () => {
    if (isSaving) {
      return;
    }

    router.push("/contenido/pagina-inicio");
  };

  const handleSave = async () => {
    if (
      !hasPendingChanges ||
      isLoading ||
      isSaving
    ) {
      return;
    }

    const socialValidationError =
      validateSocialUrls();

    if (socialValidationError) {
      setErrorMessage(socialValidationError);
      setShowSavedMessage(false);
      return;
    }

    const changedFields: Partial<FooterForm> = {};

    (
      Object.keys(form) as Array<keyof FooterForm>
    ).forEach((field) => {
      if (form[field] !== savedForm[field]) {
        changedFields[field] = field === "phone" && form.phone
          ? `${FOOTER_PHONE_PREFIX} ${formatLocalFooterPhone(form.phone)}`
          : form[field];
      }
    });

    if (
      Object.keys(changedFields).length === 0
    ) {
      return;
    }

    try {
      setIsSaving(true);
      setErrorMessage("");
      setShowSavedMessage(false);

      const updatedFooter =
        await updateFooter(changedFields);

      const updatedForm =
        footerDataToForm(updatedFooter);

      setForm(updatedForm);
      setSavedForm(updatedForm);
      setShowSavedMessage(true);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "No se pudieron guardar los cambios.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-6xl">
      <header className="mb-6 flex flex-col gap-5 border-b border-[#B7BBC4] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="erp-page-title">
            Editar footer
          </h1>
        </div>
      </header>

      {isLoading && (
        <div
          className="mb-5 rounded-md border border-[#D9DCE3] bg-[#F7F8FA] px-4 py-3 text-sm text-[#5B6270]"
          role="status"
        >
          Cargando configuración del Footer...
        </div>
      )}

      {errorMessage && (
        <div
          className="mb-5 rounded-md border border-[#E5B8B8] bg-[#FFF2F2] px-4 py-3 text-sm text-[#A12A2A]"
          role="alert"
        >
          {errorMessage}
        </div>
      )}

      {hasPendingChanges && (
        <div
          className="mb-5 rounded-md border border-[#F0D98C] bg-[#FFF9E6] px-4 py-3 text-sm text-[#6B5B00]"
          role="status"
        >
          Tienes cambios sin guardar.
        </div>
      )}

      {showSavedMessage && !hasPendingChanges && (
        <div
          className="mb-5 rounded-md border border-[#B8E0BD] bg-[#F1FAF2] px-4 py-3 text-sm text-[#287A31]"
          role="status"
        >
          Cambios guardados correctamente.
        </div>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void handleSave();
        }}
        className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-sm sm:p-7"
      >
        <section aria-labelledby="contact-title">
          <h2
            id="contact-title"
            className="border-b border-[#B7BBC4] pb-2 text-2xl font-medium text-[#4A4A4A]"
          >
            Contacto
          </h2>

          <div className="mt-5 grid gap-5">
            <FormField
              id="address"
              label="Dirección"
              value={form.address}
              onChange={(value) =>
                updateField("address", value)
              }
              placeholder="Colonia Escalón, San Salvador"
              disabled={isLoading || isSaving}
            />

            <FormField
              id="email"
              label="Correo"
              type="email"
              value={form.email}
              onChange={(value) =>
                updateField("email", value)
              }
              placeholder="contacto@tienda.com"
              disabled={isLoading || isSaving}
            />

            <FormField
              id="phone"
              label="Teléfono"
              type="tel"
              inputMode="numeric"
              prefix={FOOTER_PHONE_PREFIX}
              value={formatLocalFooterPhone(form.phone)}
              onChange={(value) =>
                updateField("phone", localFooterPhone(value))
              }
              placeholder="0000-0000"
              disabled={isLoading || isSaving}
            />
          </div>
        </section>

        <section
          aria-labelledby="social-title"
          className="mt-8"
        >
          <h2
            id="social-title"
            className="border-b border-[#B7BBC4] pb-2 text-2xl font-medium text-[#4A4A4A]"
          >
            Redes Sociales
          </h2>

          <div className="mt-5 grid gap-4">
            <SocialField
              id="facebook"
              label="Facebook"
              value={form.facebookUrl}
              onChange={(value) =>
                updateField("facebookUrl", value)
              }
              placeholder="https://facebook.com/tu-pagina"
              disabled={isLoading || isSaving}
            />

            <SocialField
              id="instagram"
              label="Instagram"
              value={form.instagramUrl}
              onChange={(value) =>
                updateField("instagramUrl", value)
              }
              placeholder="https://instagram.com/tu-usuario"
              disabled={isLoading || isSaving}
            />

            <SocialField
              id="tiktok"
              label="TikTok"
              value={form.tiktokUrl}
              onChange={(value) =>
                updateField("tiktokUrl", value)
              }
              placeholder="https://tiktok.com/@tu-usuario"
              disabled={isLoading || isSaving}
            />

            <SocialField
              id="x"
              label="X (Twitter)"
              value={form.xUrl}
              onChange={(value) =>
                updateField("xUrl", value)
              }
              placeholder="https://x.com/tu-usuario"
              disabled={isLoading || isSaving}
            />
          </div>
        </section>

        <section
          aria-labelledby="description-title"
          className="mt-8"
        >
          <h2
            id="description-title"
            className="border-b border-[#B7BBC4] pb-2 text-lg font-medium text-[#4A4A4A]"
          >
            Descripción
          </h2>

          <div className="mt-4">
            <label
              htmlFor="description"
              className="mb-2 block text-sm font-medium text-[#4A4A4A]"
            >
              Descripción del footer
            </label>

            <textarea
              id="description"
              value={form.description}
              onChange={(event) =>
                updateField(
                  "description",
                  event.target.value,
                )
              }
              maxLength={1000}
              rows={4}
              disabled={isLoading || isSaving}
              placeholder="Tu tienda de confianza, envíos a todo el país."
              className="w-full resize-y rounded-md border border-[#B7BBC4] bg-white px-3 py-2.5 text-sm text-[#2F2F2F] outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 disabled:cursor-not-allowed disabled:bg-[#F7F8FA]"
            />

            <p className="mt-1 text-xs text-[#7A7F89]">
              {form.description.length}/1000 caracteres
            </p>
          </div>
        </section>

        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-[#E5E7EB] pt-6 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={handleCancel}
            disabled={isSaving || isLoading}
            className="h-10 rounded border border-brand-primary bg-white px-6 font-medium text-brand-primary transition-colors hover:bg-brand-primary hover:text-white disabled:cursor-not-allowed disabled:border-[#D9DCE3] disabled:text-[#A4A8B0] disabled:hover:bg-white disabled:hover:text-[#A4A8B0]"
          >
            Cancelar
          </button>

          <button
            type="submit"
            disabled={
              !hasPendingChanges ||
              isSaving ||
              isLoading
            }
            className="h-10 rounded bg-brand-primary px-6 font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </form>
    </main>
  );
}

interface FormFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  inputMode?: "numeric";
  prefix?: string;
  disabled?: boolean;
}

function FormField({
  id,
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  inputMode,
  prefix,
  disabled = false,
}: FormFieldProps) {
  return (
    <div className="max-w-xl">
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-medium text-[#2F2F2F]"
      >
        {label}
      </label>

      <div className="relative">
        {prefix && (
          <span id={`${id}-prefix`} className="pointer-events-none absolute inset-y-px left-px flex items-center rounded-l-md border-r border-[#B7BBC4] bg-brand-background px-3 text-sm font-medium text-brand-text-oscuro">
            {prefix}
          </span>
        )}
        <input
          id={id}
          type={type}
          inputMode={inputMode}
          aria-describedby={prefix ? `${id}-prefix` : undefined}
          value={value}
          onChange={(event) =>
            onChange(event.target.value)
          }
          placeholder={placeholder}
          disabled={disabled}
          className={`h-10 w-full rounded-md border border-[#B7BBC4] bg-white pr-3 text-sm text-[#2F2F2F] outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 disabled:cursor-not-allowed disabled:bg-[#F7F8FA] ${prefix ? "pl-[4.5rem]" : "pl-3"}`}
        />
      </div>
    </div>
  );
}

interface SocialFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
}

function SocialField({
  id,
  label,
  value,
  onChange,
  placeholder,
  disabled = false,
}: SocialFieldProps) {
  return (
    <div className="grid gap-2 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-center sm:gap-5">
      <label
        htmlFor={id}
        className="text-sm font-medium text-[#2F2F2F]"
      >
        {label}
      </label>

      <input
        id={id}
        type="url"
        value={value}
        onChange={(event) =>
          onChange(event.target.value)
        }
        placeholder={placeholder}
        disabled={disabled}
        className="h-10 w-full rounded-md border border-[#B7BBC4] bg-white px-3 text-sm text-[#2F2F2F] outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 disabled:cursor-not-allowed disabled:bg-[#F7F8FA]"
      />
    </div>
  );
}
