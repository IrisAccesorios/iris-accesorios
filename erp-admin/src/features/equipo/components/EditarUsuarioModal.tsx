"use client";

import { useCallback, useEffect, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useRoles } from "@/features/equipo/hooks/useRoles";
import { useUpdateUser } from "@/features/equipo/hooks/useUpdateUser";
import { ModulePermissionsField, withoutDashboardModule } from "./ModulePermissionsField";
import {
  getUserModulePermissions,
  updateUserModulePermissions,
} from "../services/module-permissions.service";
import type {
  ModulePermissionOption,
} from "../types/module-permissions.types";

import {
  ESTADO_EDITABLE_OPTIONS,
  type Colaborador,
} from "@/features/equipo/types";

import {
  editarUsuarioSchema,
  type EditarUsuarioForm,
} from "@/features/equipo/schemas/equipo.schema";

import {
  FormField,
  formInputClass,
} from "./formPrimitives";

export interface EditarUsuarioModalProps {
  isOpen: boolean;
  onClose: () => void;
  colaborador: Colaborador | null;
  onSuccess: (nombre: string) => void;
}

function separarNombreCompleto(nombreCompleto: string): {
  firstName: string;
  lastName: string;
} {
  const partes = nombreCompleto
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const [firstName = "", ...resto] = partes;

  return {
    firstName,
    lastName: resto.join(" "),
  };
}

function convertirEstadoAIsActive(estado: string): boolean {
  const estadoNormalizado = estado.trim().toLowerCase();

  return (
    estadoNormalizado === "activo" ||
    estadoNormalizado === "active" ||
    estadoNormalizado === "true"
  );
}

function obtenerEstadoEditable(
  estado: Colaborador["estado"],
): "activo" | "desactivado" {
  return estado === "desactivado"
    ? "desactivado"
    : "activo";
}

export function EditarUsuarioModal({
  isOpen,
  onClose,
  colaborador,
  onSuccess,
}: EditarUsuarioModalProps) {
  const {
    updateUser,
    isLoading,
    error: updateError,
    clearError,
  } = useUpdateUser();

  const {
    roles,
    options: roleOptions,
    isLoading: isLoadingRoles,
    error: rolesError,
  } = useRoles();

  const {
    register,
    control,
    reset,
    setValue,
    handleSubmit,
    formState: {
      errors,
      isSubmitting,
    },
  } = useForm<EditarUsuarioForm>({
    resolver: zodResolver(editarUsuarioSchema),
    mode: "onChange",
    defaultValues: {
      nombreCompleto: "",
      correo: "",
      nombreUsuario: "",
      rol: "",
      estado: "activo",
    },
  });

  const selectedRoleId = useWatch({ control, name: "rol" });
  const selectedRole = roles.find((role) => role.id === selectedRoleId);
  const isAdmin = selectedRole?.name.trim().toUpperCase() === "ADMIN";
  const isEmployee = selectedRole?.name.trim().toUpperCase() === "EMPLEADO";

  const [availableModules, setAvailableModules] = useState<ModulePermissionOption[]>([]);
  const [selectedModules, setSelectedModules] = useState<string[]>([]);
  const [permissionsLoading, setPermissionsLoading] = useState(false);
  const [permissionsError, setPermissionsError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [detailsSaved, setDetailsSaved] = useState(false);
  const [serverRoleNames, setServerRoleNames] = useState<string[] | null>(null);

  const loadPermissions = useCallback(async (signal?: AbortSignal) => {
    if (!colaborador) return;
    setPermissionsLoading(true);
    setPermissionsError(null);
    try {
      const result = await getUserModulePermissions(colaborador.id, signal);
      if (signal?.aborted) return;
      setAvailableModules(result.modules.map((module) => ({
        code: module.moduleCode,
        label: module.label,
        description: module.description,
      })));
      setSelectedModules(withoutDashboardModule(result.assignedModules));
      setServerRoleNames(result.visualRoles);
    } catch (error) {
      if (signal?.aborted) return;
      setPermissionsError(error instanceof Error ? error.message : "No fue posible consultar los permisos.");
    } finally {
      if (!signal?.aborted) setPermissionsLoading(false);
    }
  }, [colaborador]);

  useEffect(() => {
    if (!isOpen || !colaborador) return;
    const controller = new AbortController();
    void loadPermissions(controller.signal);
    return () => controller.abort();
  }, [isOpen, colaborador, loadPermissions]);

  useEffect(() => {
  if (!colaborador || !isOpen) {
    return;
  }

  clearError();
  setSaveError(null);
  setDetailsSaved(false);
  setSelectedModules([]);
  setAvailableModules([]);
  setServerRoleNames(null);

  reset({
    nombreCompleto: colaborador.nombre,
    correo: colaborador.correo,
    nombreUsuario: colaborador.correo.split("@")[0],
    rol: colaborador.roleId ?? "",
    estado: obtenerEstadoEditable(
      colaborador.estado,
    ),
  });
}, [
  colaborador,
  isOpen,
  reset,
  clearError,
]);
  
  // La tabla puede entregar roleId vacío. Resolver el ID real usando
  // visualRoles del GET y el catálogo de roles, sin sobrescribir cambios manuales.
  useEffect(() => {
    if (!isOpen || !colaborador || !serverRoleNames || roles.length === 0) return;
    if (roles.some((role) => role.id === selectedRoleId)) return;

    const matchingRole = roles.find((role) =>
      serverRoleNames.some(
        (name) => name.trim().toUpperCase() === role.name.trim().toUpperCase(),
      ),
    );

    if (matchingRole) {
      setValue("rol", matchingRole.id, { shouldValidate: true });
    }
  }, [isOpen, colaborador, roles, selectedRoleId, serverRoleNames, setValue]);

  const handleClose = () => {
    clearError();
    setSaveError(null);
    setDetailsSaved(false);
    onClose();
  };

  const onSubmit = async (data: EditarUsuarioForm): Promise<void> => {
    if (!colaborador) return;
    setSaveError(null);
    if (!roles.some((role) => role.id === data.rol)) {
      setSaveError("No se pudo identificar el rol del usuario. Vuelve a abrir el formulario.");
      return;
    }

    // Guardar primero los datos personales. Si ya se guardaron y falló el PUT,
    // un reintento no repetirá innecesariamente la actualización de datos.
    if (!detailsSaved) {
      const { firstName, lastName } = separarNombreCompleto(data.nombreCompleto);
      try {
        await updateUser(colaborador.id, {
          firstName,
          lastName,
          email: data.correo.trim().toLowerCase(),
          roleIds: [data.rol],
          isActive: convertirEstadoAIsActive(data.estado),
        });
        setDetailsSaved(true);
      } catch {
        return; // useUpdateUser muestra el error.
      }
    }

    if (isEmployee) {
      try {
        await updateUserModulePermissions(colaborador.id, {
          modulePermissions: withoutDashboardModule(selectedModules),
        });
        // Reconsultar después de guardar, para confirmar el estado real.
        await loadPermissions();
      } catch (error) {
        setSaveError(
          `Los datos personales se guardaron, pero no se pudieron actualizar o verificar los permisos: ${
            error instanceof Error ? error.message : "Error desconocido"
          }. Puedes reintentar sin volver a guardar los datos personales.`,
        );
        return;
      }
    }

    onSuccess(data.nombreCompleto.trim());
    handleClose();
  };

  if (!colaborador) {
    return null;
  }

  const isSaving = isSubmitting || isLoading;
  const permissionsUnavailable = isEmployee && (permissionsLoading || Boolean(permissionsError) || availableModules.length === 0);
  const isRoleCatalogUnavailable =
    isLoadingRoles ||
    Boolean(rolesError) ||
    roleOptions.length === 0 ||
    !selectedRole;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={`Editar usuario: ${colaborador.nombre}`}
      headerDivider={false}
      size="xl"
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="text-left"
      >
        <div className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
          <div className="space-y-4">
            <p className="text-base font-semibold text-gray-900">
              Información personal
            </p>

            <FormField label="Nombre completo">
              <input
                {...register("nombreCompleto")}
                className={formInputClass}
                disabled={isSaving}
              />

              {errors.nombreCompleto && (
                <p className="mt-1 text-xs text-red-500">
                  {errors.nombreCompleto.message}
                </p>
              )}
            </FormField>

            <Controller
              name="rol"
              control={control}
              render={({ field }) => (
                <Select
                  label="Rol"
                  value={field.value}
                  onChange={field.onChange}
                  options={roleOptions}
                  placeholder={
                    isLoadingRoles
                      ? "Cargando roles..."
                      : "Seleccionar un rol"
                  }
                  disabled={
                    isSaving || isRoleCatalogUnavailable || permissionsUnavailable
                  }
                />
              )}
            />

            {errors.rol && (
              <p className="mt-1 text-xs text-red-500">
                {errors.rol.message}
              </p>
            )}

            {rolesError && (
              <p className="mt-1 text-xs text-red-500">
                {rolesError}
              </p>
            )}
          </div>

          <div className="space-y-4">
            <p className="text-base font-semibold text-gray-900">
              Seguridad
            </p>

            <FormField label="Correo de contacto">
              <input
                type="email"
                {...register("correo")}
                className={formInputClass}
                disabled={isSaving}
              />

              {errors.correo && (
                <p className="mt-1 text-xs text-red-500">
                  {errors.correo.message}
                </p>
              )}
            </FormField>

           <FormField label="Nombre de usuario">
              <input
                {...register("nombreUsuario")}
                className={`${formInputClass} cursor-not-allowed bg-gray-100`}
                readOnly
                aria-readonly="true"
              />

              {errors.nombreUsuario && (
                <p className="mt-1 text-xs text-red-500">
                  {errors.nombreUsuario.message}
                </p>
              )}
            </FormField>
          </div>
        </div>

        {(isEmployee || isAdmin) && (
          <div className="mt-6">
            <ModulePermissionsField
              options={availableModules}
              selectedModules={selectedModules}
              onChange={(modules) => {
                setSelectedModules(modules);
                setSaveError(null);
              }}
              isPrivileged={isAdmin}
              disabled={isSaving}
              isLoading={isEmployee && permissionsLoading}
              error={isEmployee ? permissionsError : null}
              onRetry={() => void loadPermissions()}
            />
          </div>
        )}

        <div className="mt-8 max-w-40">
          <Controller
            name="estado"
            control={control}
            render={({ field }) => (
              <Select
                label="Estado"
                value={field.value}
                onChange={field.onChange}
                options={ESTADO_EDITABLE_OPTIONS}
                placeholder="Estados"
              />
            )}
          />

          {errors.estado && (
            <p className="mt-1 text-xs text-red-500">
              {errors.estado.message}
            </p>
          )}
        </div>

        {(saveError || updateError) && (
          <div role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {saveError || updateError}
          </div>
        )}


        <div className="mt-8 flex items-center justify-center gap-4 pt-2">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSaving}
            className="w-36 rounded-md border border-brand-primary py-2 text-sm font-medium text-brand-primary transition-colors hover:bg-brand-secondary disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cerrar
          </button>

          <button
          type="submit"
          disabled={
            isSaving || isRoleCatalogUnavailable || permissionsUnavailable
          }
          className="w-36 rounded-md bg-brand-primary py-2 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSaving ? "Guardando..." : "Guardar"}
        </button>
        </div>
      </form>
    </Modal>
  );
}
