"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal/Modal";
import Button from "@/components/ui/Button";
import type {
  Branch,
  BranchFormMode,
  BranchFormValues,
  BranchLocationOption,
} from "../types/branches.types";

interface BranchFormModalProps {
  isOpen: boolean;
  mode: BranchFormMode;
  branch?: Branch | null;
  departments: BranchLocationOption[];
  districts: BranchLocationOption[];
  onClose: () => void;
  onSave: (values: BranchFormValues) => void;
  onDepartmentChange: (departmentId: string) => void;
}

const INITIAL_VALUES: BranchFormValues = {
  code: "",
  name: "",
  departmentId: "",
  districtId: "",
  address: "",
  phone: "",
  allowsPickup: false,
};

const inputClassName =
  "w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm text-gray-800 outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20";

const labelClassName = "mb-1.5 block text-sm font-medium text-gray-700";

export function BranchFormModal({
  isOpen,
  mode,
  branch,
  departments,
  districts,
  onClose,
  onSave,
  onDepartmentChange,
}: BranchFormModalProps) {
  const [values, setValues] = useState<BranchFormValues>(INITIAL_VALUES);
  const [validationError, setValidationError] = useState("");

  useEffect(() => {
    if (!isOpen) return;

    setValidationError("");

    if (mode === "edit" && branch) {
      setValues({
        code: branch.code,
        name: branch.name,
        departmentId: branch.departmentId
          ? String(branch.departmentId)
          : "",
        districtId: branch.districtId
          ? String(branch.districtId)
          : "",
        address: branch.address ?? "",
        phone: (branch.phone ?? "").replace(/^\+503\s*/, "").replace(/[\s-]/g, ""),
        allowsPickup: branch.allowsPickup,
      });
    } else {
      setValues(INITIAL_VALUES);
    }
  }, [isOpen, mode, branch]);

  const updateField = <K extends keyof BranchFormValues>(
    field: K,
    value: BranchFormValues[K],
  ) => {
    setValues((current) => ({ ...current, [field]: value }));
    setValidationError("");
  };

  const handleDepartmentChange = (departmentId: string) => {
    setValues((current) => ({
      ...current,
      departmentId,
      districtId: "",
    }));
    setValidationError("");
    onDepartmentChange(departmentId);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const normalizedValues = {
      ...values,
      code: mode === "create" ? `SUC-${Date.now()}` : values.code,
      name: values.name.trim(),
      address: values.address.trim(),
      phone: values.phone.trim(),
    };

    if (normalizedValues.name.length < 2) {
      setValidationError("El nombre debe tener al menos 2 caracteres.");
      return;
    }

    if (!normalizedValues.departmentId || !normalizedValues.districtId) {
      setValidationError("Selecciona un departamento y un distrito.");
      return;
    }

    if (!normalizedValues.address) {
      setValidationError("La dirección es obligatoria.");
      return;
    }

    if (normalizedValues.address.length > 255) {
      setValidationError("La dirección no puede superar 255 caracteres.");
      return;
    }

    if (normalizedValues.phone && !/^\d{8}$/.test(normalizedValues.phone)) {
      setValidationError("El teléfono debe tener exactamente 8 dígitos.");
      return;
    }

    onSave(normalizedValues);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === "create" ? "Nueva sucursal" : "Editar sucursal"}
      size="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6 pt-3">
        <section>
          <h3 className="mb-4 text-base font-semibold text-gray-900">
            Identificación
          </h3>

          <div className="grid grid-cols-1 gap-4">
            <div>
              <label htmlFor="branch-name" className={labelClassName}>
                Nombre <span className="text-red-500">*</span>
              </label>
              <input
                id="branch-name"
                required
                minLength={2}
                maxLength={150}
                value={values.name}
                onChange={(event) => updateField("name", event.target.value)}
                placeholder="Nombre de la sucursal"
                className={inputClassName}
              />
            </div>
          </div>
        </section>

        <section className="border-t border-gray-200 pt-5">
          <h3 className="mb-4 text-base font-semibold text-gray-900">
            Ubicación
          </h3>

          <div className="grid grid-cols-1 gap-4">
            <div>
              <label htmlFor="branch-department" className={labelClassName}>
                Departamento <span className="text-red-500">*</span>
              </label>
              <select
                id="branch-department"
                required
                value={values.departmentId}
                onChange={(event) =>
                  handleDepartmentChange(event.target.value)
                }
                className={inputClassName}
              >
                <option value="">Seleccionar departamento</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="branch-district" className={labelClassName}>
                Distrito <span className="text-red-500">*</span>
              </label>
              <select
                id="branch-district"
                required
                value={values.districtId}
                onChange={(event) =>
                  updateField("districtId", event.target.value)
                }
                disabled={!values.departmentId}
                className={inputClassName}
              >
                <option value="">Seleccionar distrito</option>
                {districts.map((district) => (
                  <option key={district.id} value={district.id}>
                    {district.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4">
            <label htmlFor="branch-address" className={labelClassName}>
              Dirección <span className="text-red-500">*</span>
            </label>
            <textarea
              id="branch-address"
              required
              maxLength={255}
              rows={3}
              value={values.address}
              onChange={(event) => updateField("address", event.target.value)}
              placeholder="Dirección completa de la sucursal"
              className={inputClassName}
            />
          </div>
        </section>

        <section className="border-t border-gray-200 pt-5">
          <h3 className="mb-4 text-base font-semibold text-gray-900">
            Contacto
          </h3>

          <div>
            <label htmlFor="branch-phone" className={labelClassName}>
              Teléfono
            </label>
            <input
              id="branch-phone"
              type="tel"
              inputMode="numeric"
              value={values.phone}
              onChange={(event) =>
                updateField("phone", event.target.value.replace(/\D/g, "").slice(0, 8))
              }
              placeholder="Ej. 22222222"
              className={inputClassName}
            />
          </div>
        </section>

        <section className="flex items-center justify-between gap-4 border-t border-gray-200 pt-5">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">
              Retiro en tienda
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              Permitir que los clientes recojan sus pedidos en esta sucursal.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={values.allowsPickup}
            aria-label="Permitir retiro en tienda"
            onClick={() =>
              updateField("allowsPickup", !values.allowsPickup)
            }
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 ${
              values.allowsPickup ? "bg-brand-primary" : "bg-gray-300"
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                values.allowsPickup ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </section>

        {validationError && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {validationError}
          </p>
        )}

        <footer className="flex flex-col-reverse justify-end gap-3 border-t border-gray-200 pt-5 sm:flex-row">
          <Button type="button" onClick={onClose}>
            Cancelar
          </Button>

          <Button type="submit">
            Guardar
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
