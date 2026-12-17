"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, LoaderCircle, ShieldAlert, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";

import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { ApiRequestError } from "@/lib/api-client";
import { clearAuthSession } from "@/lib/auth-session";
import { getOrders } from "@/services/orders/orders.service";
import { deleteCustomerAccount } from "@/services/profile/delete-account.service";
import {
  advanceDeleteAccountStage,
  buildDeleteAccountPayload,
  canSubmitDeleteAccount,
  getDeleteAccountCopy,
  getDeleteAccountErrorMessage,
  hasActiveAccountOrders,
  type DeleteAccountStage,
} from "./delete-account-flow";

const copy = getDeleteAccountCopy();

export default function DeleteAccountSection() {
  const router = useRouter();
  const passwordRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [stage, setStage] = useState<DeleteAccountStage>("closed");
  const [password, setPassword] = useState("");
  const [activeOrders, setActiveOrders] = useState(false);
  const [isCheckingOrders, setIsCheckingOrders] = useState(false);
  const [ordersCheckError, setOrdersCheckError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const closeFlow = useCallback(() => {
    if (isDeleting) return;
    setStage("closed");
    setPassword("");
    setError(null);
    setOrdersCheckError(null);
  }, [isDeleting]);

  useEffect(() => {
    if (stage === "confirm") passwordRef.current?.focus();
  }, [stage]);

  useEffect(() => {
    if (stage === "closed") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isDeleting) closeFlow();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeFlow, isDeleting, stage]);

  const openFlow = () => {
    setError(null);
    setOrdersCheckError(null);
    setStage(advanceDeleteAccountStage(stage, "open"));
  };

  const continueToConfirmation = async () => {
    setIsCheckingOrders(true);
    setOrdersCheckError(null);

    try {
      const response = await getOrders({ page: 1, limit: 100 });
      setActiveOrders(hasActiveAccountOrders(response.data));
    } catch (caughtError) {
      setActiveOrders(false);
      setOrdersCheckError(
        caughtError instanceof Error
          ? caughtError.message
          : "No pudimos verificar tus pedidos. Puedes continuar y confirmar la eliminación.",
      );
    } finally {
      setIsCheckingOrders(false);
      setStage(advanceDeleteAccountStage(stage, "continue"));
    }
  };

  const submitDeletion = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmitDeleteAccount(isDeleting, password)) {
      setError("Ingresa tu contraseña actual para continuar.");
      return;
    }

    setError(null);
    setIsDeleting(true);
    try {
      await deleteCustomerAccount(buildDeleteAccountPayload(password).currentPassword);
      setPassword("");
      setStage("closed");
      clearAuthSession();
      router.replace("/");
    } catch (caughtError) {
      setIsDeleting(false);
      setError(
        caughtError instanceof ApiRequestError
          ? getDeleteAccountErrorMessage(caughtError.status)
          : "No pudimos eliminar tu cuenta. Inténtalo nuevamente.",
      );
    }
  };

  return (
    <>
      <section
        aria-labelledby="danger-zone-title"
        className="rounded-xl border border-red-200 bg-red-50/60 p-6 shadow-sm"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
          <div>
            <h2 id="danger-zone-title" className="text-lg font-bold text-red-900">{copy.dangerTitle}</h2>
            <p className="mt-1 text-sm leading-6 text-red-800">
              Esta acción afecta el acceso a tu cuenta y no es necesaria para cerrar sesión.
            </p>
          </div>
        </div>
        <button
          ref={triggerRef}
          type="button"
          onClick={openFlow}
          className="mt-5 inline-flex items-center gap-2 rounded-lg border border-red-600 bg-white px-4 py-2.5 text-sm font-bold text-red-700 transition hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          {copy.actionLabel}
        </button>
      </section>

      <ConfirmDialog
        isOpen={stage === "info"}
        title="Eliminar mi cuenta"
        description={`${copy.infoDescription} ${copy.reRegistrationNote}`}
        confirmLabel={isCheckingOrders ? "Verificando pedidos..." : "Continuar"}
        cancelLabel="Cancelar"
        variant="danger"
        isLoading={isCheckingOrders}
        onCancel={closeFlow}
        onConfirm={() => void continueToConfirmation()}
      />

      {stage === "confirm" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/60 p-4 backdrop-blur-xs"
          onClick={closeFlow}
        >
          <div
            className="max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-red-200 bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-stone-100 px-6 py-5">
              <div>
                <h2 id="delete-account-confirm-title" className="text-lg font-bold text-red-900 sm:text-xl">
                  Confirmar eliminación definitiva
                </h2>
                <p className="mt-1 text-sm leading-6 text-stone-600">
                  Escribe tu contraseña actual para confirmar. Los pedidos existentes no se cancelarán.
                </p>
              </div>
              <button
                type="button"
                onClick={closeFlow}
                disabled={isDeleting}
                aria-label="Cerrar confirmación de eliminación"
                className="rounded-lg p-1.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-700 disabled:opacity-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(event) => void submitDeletion(event)} noValidate>
              <div className="space-y-4 px-6 py-5">
                {activeOrders && (
                  <div role="alert" className="flex gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>{copy.activeOrdersWarning}</span>
                  </div>
                )}
                {ordersCheckError && (
                  <p role="status" className="text-sm text-amber-800">{ordersCheckError}</p>
                )}
                <div>
                  <label htmlFor="delete-account-password" className="block text-sm font-semibold text-stone-800">
                    Contraseña actual
                  </label>
                  <input
                    ref={passwordRef}
                    id="delete-account-password"
                    type="password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError(null);
                    }}
                    autoComplete="current-password"
                    disabled={isDeleting}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? "delete-account-password-error" : undefined}
                    className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100 disabled:bg-stone-50"
                  />
                  {error && <p id="delete-account-password-error" role="alert" className="mt-1.5 text-sm font-medium text-red-600">{error}</p>}
                </div>
              </div>
              <div className="flex flex-col-reverse gap-3 rounded-b-2xl border-t border-stone-100 bg-[#FAFAFA] px-6 py-4 sm:flex-row sm:justify-end">
                <button type="button" onClick={closeFlow} disabled={isDeleting} className="rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 disabled:opacity-50">
                  Cancelar
                </button>
                <button type="submit" disabled={!canSubmitDeleteAccount(isDeleting, password)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">
                  {isDeleting && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {isDeleting ? "Eliminando..." : "Eliminar cuenta definitivamente"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
