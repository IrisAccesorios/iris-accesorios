"use client";

import { normalizeWhitespace } from "@/utils/normalizeWhitespace";

import { Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  createPuntoVentaService,
  deletePuntoVentaService,
  updatePuntoVentaService,
} from "../services/punto-venta.service";
import type { PuntoVentaService } from "../types/punto-venta.types";

interface ServiceManagerModalProps {
  readonly open: boolean;
  readonly services: readonly PuntoVentaService[];
  readonly onClose: () => void;
  readonly onChanged: () => Promise<void>;
}



export function ServiceManagerModal({
  open,
  services,
  onClose,
  onChanged,
}: ServiceManagerModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingDescription, setEditingDescription] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<PuntoVentaService | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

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

  const validate = (value: string) => {
    const name = normalizeWhitespace(value);
    if (!name) return "Escribe el nombre del servicio.";
    if (name.length < 2) return "El nombre debe tener al menos 2 caracteres.";
    if (name.length > 200) return "El nombre no puede superar 200 caracteres.";
    return null;
  };

  const handleCreate = async () => {
    const validation = validate(newName);
    if (validation) return setError(validation);

    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await createPuntoVentaService({
        name: normalizeWhitespace(newName),
        ...(newDescription.trim() ? { description: newDescription.trim() } : {}),
      });
      setNewName("");
      setNewDescription("");
      setSuccess("Servicio agregado correctamente.");
      await onChanged();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "No se pudo crear el servicio.");
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async () => {
    if (!editingId) return;
    const validation = validate(editingName);
    if (validation) return setError(validation);

    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await updatePuntoVentaService(editingId, {
        name: normalizeWhitespace(editingName),
        description: editingDescription.trim(),
      });
      setEditingId(null);
      setSuccess("Servicio actualizado correctamente.");
      await onChanged();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "No se pudo editar el servicio.");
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
      await deletePuntoVentaService(deleteTarget.id);
      if (editingId === deleteTarget.id) setEditingId(null);
      setDeleteTarget(null);
      setSuccess("Servicio eliminado correctamente.");
      await onChanged();
    } catch (requestError) {
      setDeleteTarget(null);
      setError(requestError instanceof Error ? requestError.message : "No se pudo eliminar el servicio.");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#101828]/50 p-3 sm:p-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="service-manager-title"
        className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-start justify-between border-b border-[#EAECF0] px-4 py-4 sm:px-6">
          <div className="pr-8">
            <h2 id="service-manager-title" className="text-xl font-semibold text-[#101828]">
              Administrar servicios
            </h2>
            <p className="mt-1 text-sm text-[#667085]">
              Administra los nombres disponibles. El precio se define en cada venta.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar" className="absolute right-3 top-3 rounded-lg p-2 text-[#667085] hover:bg-[#F2F4F7]">
            <X className="size-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <label htmlFor="new-service-name" className="text-sm font-semibold text-[#344054]">Nuevo servicio</label>
          <div className="mt-2 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <input ref={inputRef} id="new-service-name" value={newName} maxLength={200} onChange={(event) => { setNewName(event.target.value); setError(""); }} placeholder="Ejemplo: Corte de cabello" className="h-11 rounded-lg border border-[#D0D5DD] px-3 text-sm outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20" />
            <button type="button" onClick={() => void handleCreate()} disabled={busy} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-brand-primary px-5 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-50">
              <Plus className="size-4" /> Agregar
            </button>
          </div>
          <textarea value={newDescription} onChange={(event) => setNewDescription(event.target.value)} rows={2} maxLength={500} placeholder="Descripción opcional" className="mt-3 w-full resize-none rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20" />

          {error && <p role="alert" className="mt-4 rounded-lg bg-[#FEF3F2] p-3 text-sm text-[#B42318]">{error}</p>}
          {success && <p role="status" className="mt-4 rounded-lg bg-[#ECFDF3] p-3 text-sm text-[#067647]">{success}</p>}

          <h3 className="mt-7 text-sm font-semibold text-[#344054]">Servicios existentes</h3>
          <div className="mt-3 space-y-3">
            {services.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#D0D5DD] p-6 text-center text-sm text-[#667085]">Todavía no hay servicios.</p>
            ) : services.map((service) => (
              <article key={service.id} className="rounded-xl border border-[#EAECF0] p-3 sm:p-4">
                {editingId === service.id ? (
                  <div className="space-y-2">
                    <input value={editingName} onChange={(event) => setEditingName(event.target.value)} maxLength={200} className="h-10 w-full rounded-lg border border-brand-primary px-3 text-sm outline-none ring-1 ring-brand-primary" aria-label={`Editar ${service.title}`} />
                    <textarea value={editingDescription} onChange={(event) => setEditingDescription(event.target.value)} rows={2} maxLength={500} placeholder="Descripción opcional" className="w-full resize-none rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm outline-none" />
                  </div>
                ) : (
                  <div>
                    <p className="font-semibold text-[#101828]">{service.title}</p>
                    {service.description && <p className="mt-1 text-sm text-[#667085]">{service.description}</p>}
                  </div>
                )}

                <div className="mt-3 grid grid-cols-2 gap-2 sm:ml-auto sm:max-w-[280px]">
                  {editingId === service.id ? (
                    <>
                      <button type="button" onClick={() => void handleUpdate()} disabled={busy} className="h-10 rounded-lg bg-brand-primary text-sm font-semibold text-white hover:bg-brand-primary-hover">Guardar</button>
                      <button type="button" onClick={() => setEditingId(null)} disabled={busy} className="h-10 rounded-lg border border-[#D0D5DD] text-sm font-semibold">Cancelar</button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => { setEditingId(service.id); setEditingName(service.title); setEditingDescription(service.description); setError(""); setSuccess(""); }} disabled={busy} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-brand-primary text-sm font-semibold text-brand-primary hover:bg-brand-primary-soft"><Pencil className="size-4" /> Editar</button>
                      <button type="button" onClick={() => setDeleteTarget(service)} disabled={busy} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#FDA29B] text-sm font-semibold text-[#D92D20]"><Trash2 className="size-4" /> Eliminar</button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>

        <footer className="shrink-0 border-t border-[#EAECF0] p-4 sm:flex sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="h-11 w-full rounded-lg border border-brand-primary px-6 text-sm font-semibold text-brand-primary hover:bg-brand-primary-soft sm:w-auto">Cerrar</button>
        </footer>

        {deleteTarget && (
          <div className="absolute inset-0 z-10 flex items-end justify-center bg-black/40 sm:items-center sm:p-5">
            <div role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-t-2xl bg-white p-5 text-center shadow-xl sm:rounded-2xl">
              <Trash2 className="mx-auto size-10 text-[#D92D20]" />
              <h3 className="mt-4 text-lg font-semibold">¿Eliminar “{deleteTarget.title}”?</h3>
              <p className="mt-2 text-sm text-[#667085]">Ya no aparecerá en el selector. Las ventas históricas deben conservar su información.</p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <button type="button" onClick={() => setDeleteTarget(null)} disabled={busy} className="h-11 rounded-lg border border-[#D0D5DD] font-semibold">Cancelar</button>
                <button type="button" onClick={() => void handleDelete()} disabled={busy} className="h-11 rounded-lg bg-[#D92D20] font-semibold text-white disabled:opacity-50">{busy ? "Eliminando..." : "Eliminar"}</button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
}
