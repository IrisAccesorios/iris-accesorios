
"use client";

import { useCallback, useEffect, useId, useState } from "react";
import {
  Controller,
  useForm,
  useWatch,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useCreateUser } from "@/features/equipo/hooks/useCreateUser";
import { useRoles } from "@/features/equipo/hooks/useRoles";
import {
  agregarPersonaSchema,
  type AgregarPersonaForm,
} from "@/features/equipo/schemas/equipo.schema";

import { FormField, formInputClass } from "./formPrimitives";
import { ModulePermissionsField, withoutDashboardModule } from "./ModulePermissionsField";

import { listModulePermissions } from "../services/module-permissions.service";
import type { ModulePermissionOption } from "../types/module-permissions.types";

export interface AgregarPersonaResult {
  username: string;
  email: string;
  temporaryPassword: string;
}

export interface AgregarPersonaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (result: AgregarPersonaResult) => void;
}

export function AgregarPersonaModal({
  isOpen,
  onClose,
  onSuccess,
}: AgregarPersonaModalProps) {
  const usernameErrorId = useId();
  const {
    createUser,
    isLoading,
    error: createUserError,
    clearError,
  } = useCreateUser();

  const {
    roles,
    options: roleOptions,
    isLoading: isLoadingRoles,
    error: rolesError,
  } = useRoles();

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: {
      errors,
      isValid,
      isSubmitting,
    },
  } = useForm<AgregarPersonaForm>({
    resolver: zodResolver(agregarPersonaSchema),
    mode: "onChange",
    defaultValues: {
      nombre: "",
      apellido: "",
      username: "",
      correo: "",
      rol: "",
      telefono: "",
    },
  });

  // Rol seleccionado
  const selectedRoleId = useWatch({
    control,
    name: "rol",
  });

  const selectedRole = roles.find(
    (role) => role.id === selectedRoleId,
  );

  const isAdmin =
    selectedRole?.name.trim().toUpperCase() === "ADMIN";

  const isEmployee =
    selectedRole?.name.trim().toUpperCase() === "EMPLEADO";

  // Estados del catálogo de módulos
  const [availableModules, setAvailableModules] = useState<
    ModulePermissionOption[]
  >([]);

  const [selectedModules, setSelectedModules] = useState<
    string[]
  >([]);

  const [modulesLoading, setModulesLoading] = useState(false);

  const [modulesError, setModulesError] = useState<
    string | null
  >(null);

  // Cargar módulos desde el backend
  const loadModules = useCallback(async (
    signal?: AbortSignal,
  ) => {
    setModulesLoading(true);
    setModulesError(null);

    try {
      const modules = await listModulePermissions(signal);

      if (signal?.aborted) return;

      setAvailableModules(modules);
    } catch (error) {
      if (signal?.aborted) return;

      setModulesError(
        error instanceof Error
          ? error.message
          : "No fue posible cargar los módulos.",
      );
    } finally {
      if (!signal?.aborted) {
        setModulesLoading(false);
      }
    }
  }, []);

  // Consultar catálogo cuando se selecciona Empleado
  useEffect(() => {
    if (!isOpen || !isEmployee || availableModules.length > 0) {
      return;
    }

    const controller = new AbortController();

    void loadModules(controller.signal);

    return () => {
      controller.abort();
    };
  }, [
    isOpen,
    isEmployee,
    availableModules.length,
    loadModules,
  ]);

  const telefonoField = register("telefono");

  const handleClose = () => {
    clearError();
    reset();
    setSelectedModules([]);
    setModulesError(null);
    onClose();
  };

  const onSubmit = async (
    data: AgregarPersonaForm,
  ): Promise<void> => {
    try {
      const response = await createUser({
        firstName: data.nombre.trim(),
        lastName: data.apellido.trim(),
        username: data.username,
        email: data.correo,
        phone: data.telefono,
        roleIds: [data.rol],

        // Los permisos se envían únicamente para Empleado
        ...(isEmployee
          ? { modulePermissions: withoutDashboardModule(selectedModules) }
          : {}),
      });

      onSuccess({
        username: response.data.username,
        email: data.correo,
        temporaryPassword: response.temporaryPassword,
      });

      handleClose();
    } catch {
      // El hook useCreateUser gestiona el error.
    }
  };

  const isSaving = isSubmitting || isLoading;

  const isRoleCatalogUnavailable =
    isLoadingRoles ||
    Boolean(rolesError) ||
    roleOptions.length === 0;

  const isModuleCatalogUnavailable =
    isEmployee &&
    (modulesLoading ||
      Boolean(modulesError) ||
      availableModules.length === 0);

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Agregar persona"
      headerDivider={false}
      size="lg"
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="space-y-4 text-left"
      >
        <p className="-mt-2 text-sm text-gray-500">
          Completa la información para agregar un
          miembro al equipo.
        </p>

        {/* Nombre */}
        <FormField label="Nombre" required>
          <input
            {...register("nombre")}
            placeholder="Carlos Antonio"
            className={formInputClass}
            disabled={isSaving}
          />

          {errors.nombre && (
            <p className="mt-1 text-xs text-red-500">
              {errors.nombre.message}
            </p>
          )}
        </FormField>

        {/* Apellido */}
        <FormField label="Apellido" required>
          <input
            {...register("apellido")}
            placeholder="Cruz Ramírez"
            className={formInputClass}
            disabled={isSaving}
          />

          {errors.apellido && (
            <p className="mt-1 text-xs text-red-500">
              {errors.apellido.message}
            </p>
          )}
        </FormField>

        <FormField label="Nombre de usuario" required>
          <input
            {...register("username")}
            placeholder="carlos.ramirez"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-required="true"
            aria-invalid={Boolean(errors.username)}
            aria-describedby={errors.username ? usernameErrorId : undefined}
            className={formInputClass}
            disabled={isSaving}
          />

          {errors.username && (
            <p id={usernameErrorId} className="mt-1 text-xs text-red-500">
              {errors.username.message}
            </p>
          )}
        </FormField>

        {/* Correo electrónico */}
        <FormField
          label="Correo electrónico"
          required
        >
          <input
            type="email"
            {...register("correo")}
            placeholder="carlosR4522@gmail.com"
            className={formInputClass}
            disabled={isSaving}
          />

          {errors.correo && (
            <p className="mt-1 text-xs text-red-500">
              {errors.correo.message}
            </p>
          )}
        </FormField>

        {/* Rol */}
        <div>
          <Controller
            name="rol"
            control={control}
            render={({ field }) => (
              <Select
                label="Rol"
                required
                value={field.value}
                onChange={(value) => {
                  field.onChange(value);

                  // Limpiar permisos al cambiar de rol
                  setSelectedModules([]);
                  setModulesError(null);
                }}
                options={roleOptions}
                placeholder={
                  isLoadingRoles
                    ? "Cargando roles..."
                    : "Seleccionar un rol"
                }
                disabled={
                  isSaving || isRoleCatalogUnavailable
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

        {/* Permisos por módulo */}
        {(isEmployee || isAdmin) && (
          <ModulePermissionsField
            options={availableModules}
            selectedModules={selectedModules}
            onChange={setSelectedModules}
            isPrivileged={isAdmin}
            disabled={isSaving}
            isLoading={isEmployee && modulesLoading}
            error={isEmployee ? modulesError : null}
            onRetry={() => void loadModules()}
          />
        )}

        {/* Teléfono */}
        <FormField label="Teléfono" required>
          <input
            {...telefonoField}
            placeholder="6123-4322"
            maxLength={9}
            className={formInputClass}
            disabled={isSaving}
            onChange={(event) => {
              let value =
                event.target.value.replace(/\D/g, "");

              if (value.length > 4) {
                value = `${value.slice(
                  0,
                  4,
                )}-${value.slice(4, 8)}`;
              }

              event.target.value = value;
              telefonoField.onChange(event);
            }}
          />

          {errors.telefono && (
            <p className="mt-1 text-xs text-red-500">
              {errors.telefono.message}
            </p>
          )}
        </FormField>

        {/* Error al crear usuario */}
        {createUserError && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2"
          >
            <p className="text-sm text-red-700">
              {createUserError}
            </p>
          </div>
        )}

        {/* Botones */}
        <div className="flex justify-center gap-4 pt-2">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSaving}
            className="w-36 rounded-md border border-brand-primary px-4 py-2 text-sm font-medium text-brand-primary hover:bg-brand-secondary disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancelar
          </button>

          <button
            type="submit"
            disabled={
              !isValid ||
              isSaving ||
              isRoleCatalogUnavailable ||
              isModuleCatalogUnavailable
            }
            className="w-36 rounded-md bg-brand-primary px-4 py-2 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
