"use client";

import { useCallback, useEffect, useState } from "react";

import Button from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ProductResultModal } from "@/features/productos/components/ProductResultModal";
import { BranchesTable } from "./BranchesTable";
import { BranchFormModal } from "./BranchFormModal";

import {
  listBranches,
  createBranch,
  updateBranch,
  updateBranchStatus,
} from "../services/branches.service";
import {
  listDepartments,
  listDistricts,
} from "../services/locations.service";
import { useBranchesPermissions } from "../hooks/useBranchesPermissions";

import type {
  Branch,
  BranchFormMode,
  BranchFormValues,
  BranchLocationOption,
} from "../types/branches.types";

export default function BranchesPage() {
  const {
    isCheckingPermissions,
    canRead,
    canCreate,
    canUpdate,
    permissionError,
  } = useBranchesPermissions();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<BranchLocationOption[]>([]);
  const [districts, setDistricts] = useState<BranchLocationOption[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [pendingBranchIds, setPendingBranchIds] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formMode, setFormMode] = useState<BranchFormMode>("create");
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [success, setSuccess] = useState<"updated" | "deactivated" | null>(null);
  const [branchToDeactivate, setBranchToDeactivate] = useState<Branch | null>(null);
  const [deactivationError, setDeactivationError] = useState("");

  const loadBranches = useCallback(async () => {
    if (isCheckingPermissions) return;

    if (!canRead) {
      setBranches([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError("");

    try {
      const data = await listBranches();
      setBranches(data);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "No se pudieron consultar las sucursales.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [canRead, isCheckingPermissions]);

  useEffect(() => {
    void loadBranches();
  }, [loadBranches, reloadKey]);

  useEffect(() => {
    if (isCheckingPermissions || !canRead) return;

    listDepartments()
      .then(setDepartments)
      .catch((error) => {
        setLoadError(
          error instanceof Error
            ? error.message
            : "No se pudieron cargar los departamentos.",
        );
      });
  }, [canRead, isCheckingPermissions]);

  const loadDistrictOptions = async (departmentId: string) => {
    setDistricts([]);

    if (!departmentId) return;

    try {
      const data = await listDistricts(Number(departmentId));
      setDistricts(data);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "No se pudieron cargar los distritos.",
      );
    }
  };

  const handleDepartmentChange = (departmentId: string) => {
    void loadDistrictOptions(departmentId);
  };

  const retryLoading = () => {
    setReloadKey((current) => current + 1);
  };

  const openCreateModal = () => {
    if (!canCreate) return;

    setSelectedBranch(null);
    setFormMode("create");
    setDistricts([]);
    setIsModalOpen(true);
  };

  const openEditModal = (branch: Branch) => {
    if (!canUpdate) return;

    setSelectedBranch(branch);
    setFormMode("edit");
    setIsModalOpen(true);

    if (branch.departmentId) {
      void loadDistrictOptions(String(branch.departmentId));
    } else {
      setDistricts([]);
    }
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setSelectedBranch(null);
    setDistricts([]);
  };

  const handleSave = async (values: BranchFormValues) => {
    if (isSaving) return;
    if (formMode === "create" && !canCreate) return;
    if (formMode === "edit" && !canUpdate) return;

    setIsSaving(true);
    setLoadError("");
    const wasEditing = formMode === "edit";

    try {
      if (formMode === "edit" && selectedBranch) {
        await updateBranch(selectedBranch.id, values);
      } else {
        await createBranch(values);
      }

      closeModal();
      setReloadKey((current) => current + 1);

      if (wasEditing) {
        setSuccess("updated");
      }
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "No se pudo guardar la sucursal.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const isDeactivating = branchToDeactivate !== null && pendingBranchIds.includes(branchToDeactivate.id);

  const changeBranchActiveStatus = async (branch: Branch, nextIsActive: boolean) => {
    if (!canUpdate || pendingBranchIds.includes(branch.id)) return;

    setPendingBranchIds((current) => [...current, branch.id]);
    setLoadError("");

    try {
      const updatedBranch = await updateBranchStatus(branch.id, {
        isActive: nextIsActive,
      });

      setBranches((current) =>
        current.map((item) =>
          item.id === branch.id ? updatedBranch : item,
        ),
      );
      if (!nextIsActive) {
        setBranchToDeactivate(null);
        setSuccess("deactivated");
      }
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : "No se pudo cambiar el estado de la sucursal.";
      if (nextIsActive) setLoadError(message);
      else setDeactivationError(message);
    } finally {
      setPendingBranchIds((current) =>
        current.filter((id) => id !== branch.id),
      );
    }
  };

  const handleToggleActive = (branch: Branch) => {
    if (!canUpdate || pendingBranchIds.includes(branch.id)) return;
    if (!branch.isActive) {
      void changeBranchActiveStatus(branch, true);
      return;
    }
    setDeactivationError("");
    setBranchToDeactivate(branch);
  };

  const handleTogglePickup = async (branch: Branch) => {
    if (!canUpdate || !branch.isActive) return;
    if (pendingBranchIds.includes(branch.id)) return;

    setPendingBranchIds((current) => [...current, branch.id]);
    setLoadError("");

    try {
      const updatedBranch = await updateBranchStatus(branch.id, {
        allowsPickup: !branch.allowsPickup,
      });

      setBranches((current) =>
        current.map((item) =>
          item.id === branch.id ? updatedBranch : item,
        ),
      );
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el retiro en tienda.",
      );
    } finally {
      setPendingBranchIds((current) =>
        current.filter((id) => id !== branch.id),
      );
    }
  };

  if (isCheckingPermissions || isLoading) {
    return (
      <main className="p-6">
        <p className="text-sm text-gray-500">Cargando sucursales...</p>
      </main>
    );
  }

  if (!canRead) {
    return (
      <main className="p-6">
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-700">
            {permissionError || "No tienes permiso para consultar las sucursales."}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Sucursales y retiro en tienda
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Administra los locales donde tus clientes pueden recoger sus pedidos.
          </p>
        </div>

        {canCreate && (
          <Button
            type="button"
            onClick={openCreateModal}
            className="bg-brand-primary text-brand-text-claro"
          >
            Nueva sucursal
          </Button>
        )}
      </div>

      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
        <p className="text-sm text-blue-800">
          Administra las sucursales y configura cuáles permiten el retiro de
          pedidos en tienda.
        </p>
      </div>

      {loadError && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-700">{loadError}</p>
          <Button type="button" onClick={retryLoading} className="mt-3">
            Reintentar
          </Button>
        </div>
      )}

      {(!loadError || branches.length > 0) && (
        <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <BranchesTable
            branches={branches}
            canUpdate={canUpdate}
            pendingBranchIds={pendingBranchIds}
            onEdit={openEditModal}
            onToggleActive={handleToggleActive}
            onTogglePickup={handleTogglePickup}
          />
        </section>
      )}

      <BranchFormModal
        isOpen={isModalOpen}
        mode={formMode}
        branch={selectedBranch}
        departments={departments}
        districts={districts}
        onDepartmentChange={handleDepartmentChange}
        onClose={closeModal}
        onSave={handleSave}
      />

      <Modal
        isOpen={branchToDeactivate !== null}
        title="Desactivar sucursal"
        size="md"
        onClose={() => {
          if (!isDeactivating) setBranchToDeactivate(null);
        }}
      >
        <p className="mt-3 text-sm text-slate-700">
          ¿Deseas desactivar la sucursal <strong>{branchToDeactivate?.name}</strong>?
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Se desactivará y dejará de estar disponible para retiro en tienda.
        </p>
        {deactivationError && (
          <p role="alert" className="mt-3 text-sm text-red-700">{deactivationError}</p>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            disabled={isDeactivating}
            onClick={() => setBranchToDeactivate(null)}
            className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isDeactivating}
            onClick={() => {
              if (branchToDeactivate) void changeBranchActiveStatus(branchToDeactivate, false);
            }}
            className="min-h-11 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {isDeactivating ? "Desactivando..." : "Desactivar sucursal"}
          </button>
        </div>
      </Modal>

      <ProductResultModal
        isOpen={success !== null}
        type="success"
        title={success === "deactivated" ? "Sucursal desactivada correctamente" : "Sucursal actualizada correctamente"}
        message={success === "deactivated" ? "La sucursal quedó desactivada. Puedes reactivarla desde el listado." : "Los cambios de la sucursal se guardaron correctamente."}
        onClose={() => setSuccess(null)}
      />
    </main>
  );
}
