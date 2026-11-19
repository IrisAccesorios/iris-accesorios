"use client";

import { normalizeWhitespace } from "@/utils/normalizeWhitespace";

import { Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  createPurchaseCategory,
  deletePurchaseCategory,
  updatePurchaseCategory,
  type PurchaseCategory,
} from "@/features/categorias/services/categories.service";

type Props = {
  open: boolean;
  categories: readonly PurchaseCategory[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onCreated: (category: PurchaseCategory) => void;
  onDeleted: (categoryId: number) => void;
};

const CATEGORY_NAME_PATTERN = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s]+$/;



function validateName(value: string): string | null {
  const normalized = normalizeWhitespace(value);
  if (!normalized) return "Escribe el nombre de la categoría.";
  if (!CATEGORY_NAME_PATTERN.test(normalized)) {
    return "Usa únicamente letras y espacios; no se permiten números ni símbolos.";
  }
  return null;
}

export function CategoryManagerModal({
  open,
  categories,
  onClose,
  onChanged,
  onCreated,
  onDeleted,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<PurchaseCategory | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 640px)");
    const updateMode = () => setIsDesktop(media.matches);
    updateMode();
    media.addEventListener("change", updateMode);
    return () => media.removeEventListener("change", updateMode);
  }, []);

  useEffect(() => {
    if (!open) return;
    setError("");
    setSuccess("");
    setDeleteTarget(null);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, onClose, open]);

  if (!open) return null;

  const handleCreate = async () => {
    const validation = validateName(newName);
    if (validation) {
      setError(validation);
      return;
    }

    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const category = await createPurchaseCategory(normalizeWhitespace(newName));
      if (category) {
        onCreated(category);
        setNewName("");
        setSuccess("Categoría agregada correctamente.");
        await onChanged();
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "No se pudo agregar la categoría.");
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async () => {
    if (editingId === null) return;
    const validation = validateName(editingName);
    if (validation) {
      setError(validation);
      return;
    }

    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await updatePurchaseCategory(editingId, normalizeWhitespace(editingName));
      setEditingId(null);
      setEditingName("");
      setSuccess("Categoría actualizada correctamente.");
      await onChanged();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "No se pudo editar la categoría.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await deletePurchaseCategory(deleteTarget.id);
      onDeleted(deleteTarget.id);
      setDeleteTarget(null);
      setSuccess("Categoría eliminada correctamente.");
      await onChanged();
    } catch (requestError) {
      setDeleteTarget(null);
      setError(requestError instanceof Error ? requestError.message : "No se pudo eliminar la categoría.");
    } finally {
      setBusy(false);
    }
  };

  const panel = (
      <section
        role={isDesktop ? "dialog" : "region"}
        aria-modal={isDesktop ? true : undefined}
        aria-labelledby="category-manager-title"
        className={`relative flex min-w-0 w-full flex-col overflow-hidden rounded-xl border border-brand-border bg-white ${isDesktop ? "max-h-[90vh] max-w-2xl shadow-2xl" : "mt-4 shadow-sm"}`}
      >
        <div
          className="relative flex shrink-0 items-start justify-between gap-3 border-b border-brand-border py-5 sm:py-6"
          style={{ paddingInline: "clamp(1rem, 4vw, 2rem)" }}
        >
          <div className="min-w-0 pr-8">
            <h2 id="category-manager-title" className="text-[22px] font-semibold text-brand-text-oscuro sm:text-2xl">
              Administrar categorías
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-[#626873] sm:text-sm">Agrega una categoría o administra las existentes.</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar" className="absolute right-2 top-2 shrink-0 rounded p-2 text-[#5B6270] hover:bg-brand-primary-soft disabled:opacity-50 sm:right-6 sm:top-4">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          className={`min-h-0 flex-1 py-6 ${isDesktop ? "overflow-y-auto overscroll-contain" : ""}`}
          style={{ paddingInline: "clamp(1rem, 4vw, 2rem)" }}
        >
        <div>
          <label htmlFor="new-category-name" className="text-base font-semibold text-brand-text-oscuro sm:text-sm">Nueva categoría</label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row">
            <input
              ref={inputRef}
              id="new-category-name"
              value={newName}
              maxLength={120}
              onChange={(event) => {
                setNewName(event.target.value);
                setError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleCreate();
                }
              }}
              placeholder="Ejemplo: Ropa deportiva"
              className="h-12 flex-1 rounded-md border border-[#B7BAC2] px-3 text-base outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary sm:h-11 sm:text-sm"
            />
            <button type="button" onClick={() => void handleCreate()} disabled={busy} className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-brand-primary px-5 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-50 sm:h-11">
              <Plus className="h-4 w-4" /> Agregar
            </button>
          </div>
          <p className="mt-2 text-xs text-[#6B6F78]">Solo se permiten letras y espacios.</p>
        </div>

        {error && <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {success && <p role="status" className="mt-4 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{success}</p>}

        <div className="mt-8">
          <h3 className="text-base font-semibold text-brand-text-oscuro sm:text-sm">Categorías existentes</h3>
          <div className="mt-3 space-y-3 sm:space-y-0 sm:divide-y sm:divide-brand-border sm:overflow-hidden sm:rounded-lg sm:border sm:border-brand-border">
            {categories.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-[#6B6F78]">Todavía no hay categorías.</p>
            ) : categories.map((category) => (
              <div key={category.id} className="flex flex-col gap-3 rounded-lg border border-brand-border bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:rounded-none sm:border-0 sm:px-4 sm:py-3 sm:shadow-none">
                {editingId === category.id ? (
                  <input
                    value={editingName}
                    maxLength={120}
                    onChange={(event) => setEditingName(event.target.value)}
                    className="h-10 flex-1 rounded-md border border-brand-primary px-3 text-sm outline-none ring-1 ring-brand-primary"
                    aria-label={`Editar ${category.name}`}
                  />
                ) : (
                  <span className="min-w-0 flex-1 break-words text-base font-semibold text-brand-text-oscuro sm:text-sm sm:font-medium">{category.name}</span>
                )}

                <div
                  className="min-w-0 gap-2"
                  style={{
                    display: "grid",
                    gridTemplateColumns: isDesktop
                      ? "repeat(2, minmax(7rem, 8.5rem))"
                      : "repeat(2, minmax(0, 1fr))",
                    width: isDesktop ? "auto" : "100%",
                  }}
                >
                  {editingId === category.id ? (
                    <>
                      <button type="button" onClick={() => void handleUpdate()} disabled={busy} className="h-9 min-w-0 w-full rounded bg-brand-primary px-2 text-xs font-semibold text-white disabled:opacity-50">Guardar</button>
                      <button type="button" onClick={() => setEditingId(null)} disabled={busy} className="h-9 min-w-0 w-full rounded border border-brand-border px-2 text-xs font-semibold">Cancelar</button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => { setEditingId(category.id); setEditingName(category.name); setError(""); setSuccess(""); }} disabled={busy} className="inline-flex h-11 min-w-0 w-full items-center justify-center gap-1.5 overflow-hidden rounded border border-brand-primary px-2 text-sm font-semibold text-brand-primary disabled:opacity-50 sm:h-9 sm:text-xs">
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button type="button" onClick={() => { setDeleteTarget(category); setError(""); setSuccess(""); }} disabled={busy} className="inline-flex h-11 min-w-0 w-full items-center justify-center gap-1.5 overflow-hidden rounded border border-red-300 px-2 text-sm font-semibold text-red-600 disabled:opacity-50 sm:h-9 sm:text-xs">
                        <Trash2 className="h-3.5 w-3.5" /> Eliminar
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        </div>

        <div
          className="shrink-0 border-t border-brand-border bg-white py-4 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] sm:flex sm:justify-end sm:shadow-none"
          style={{ paddingInline: "clamp(1rem, 4vw, 2rem)" }}
        >
          <button type="button" onClick={onClose} disabled={busy} className="h-11 w-full rounded border border-brand-primary px-6 text-sm font-semibold text-brand-primary hover:bg-brand-primary-soft disabled:opacity-50 sm:h-10 sm:w-auto">Cerrar</button>
        </div>

        {deleteTarget && (
          <div className="absolute inset-0 z-10 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:rounded-xl sm:px-5">
            <div className="w-full max-w-md rounded-t-2xl bg-white p-5 text-center shadow-xl sm:rounded-xl sm:p-6" role="alertdialog" aria-modal="true" aria-labelledby="delete-category-title">
              <Trash2 className="mx-auto h-10 w-10 text-red-500" />
              <h3 id="delete-category-title" className="mt-4 text-xl font-semibold">¿Eliminar “{deleteTarget.name}”?</h3>
              <p className="mt-2 text-sm text-[#626873]">Esta acción solo se completará si no existen productos o inventarios relacionados.</p>
              <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-center">
                <button type="button" onClick={() => setDeleteTarget(null)} disabled={busy} className="h-11 rounded border border-brand-primary px-5 text-sm font-semibold text-brand-primary sm:h-10">Cancelar</button>
                <button type="button" onClick={() => void handleDelete()} disabled={busy} className="h-11 rounded bg-red-600 px-5 text-sm font-semibold text-white disabled:opacity-50 sm:h-10">{busy ? "Eliminando..." : "Eliminar"}</button>
              </div>
            </div>
          </div>
        )}
      </section>
  );

  if (isDesktop) {
    return createPortal(
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 px-6 py-8">
        {panel}
      </div>,
      document.body,
    );
  }

  return panel;
}
