
"use client";

import type { ModulePermissionOption } from
  "@/features/equipo/types/module-permissions.types";

interface ModulePermissionsFieldProps {
  options: ModulePermissionOption[];
  selectedModules: string[];
  onChange: (modules: string[]) => void;
  isPrivileged?: boolean;
  disabled?: boolean;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export function ModulePermissionsField({
  options,
  selectedModules,
  onChange,
  isPrivileged = false,
  disabled = false,
  isLoading = false,
  error = null,
  onRetry,
}: ModulePermissionsFieldProps) {
  const toggleModule = (code: string) => {
    if (disabled || isPrivileged) return;

    const updated = selectedModules.includes(code)
      ? selectedModules.filter((item) => item !== code)
      : [...selectedModules, code];

    onChange(updated);
  };

  return (
    <fieldset
      className="space-y-3"
      disabled={disabled || isPrivileged}
    >
      <legend className="text-sm font-semibold text-gray-900">
        Acceso a módulos
      </legend>

      {isPrivileged ? (
        <p className="rounded-md bg-gray-50 p-3 text-sm text-gray-600">
          Este rol tiene acceso a todos los módulos.
        </p>
      ) : (
        <>
          <p className="text-sm text-gray-500">
            Selecciona los módulos a los que tendrá acceso.
            Cada selección habilita las acciones definidas
            para ese módulo.
          </p>

          {isLoading ? (
            <p role="status" className="text-sm text-gray-500">
              Cargando módulos...
            </p>
          ) : error ? (
            <div role="alert" className="space-y-2">
              <p className="text-sm text-red-600">{error}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="text-sm font-medium text-brand-primary"
                >
                  Reintentar
                </button>
              )}
            </div>
          ) : options.length === 0 ? (
            <p className="text-sm text-gray-500">
              No hay módulos disponibles.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {options.map((module) => (
                  <label
                    key={module.code}
                    className="flex cursor-pointer items-start gap-3 rounded-md border border-gray-200 p-3 hover:bg-gray-50"
                  >
                    <input
                      type="checkbox"
                      value={module.code}
                      checked={selectedModules.includes(module.code)}
                      onChange={() => toggleModule(module.code)}
                      disabled={disabled}
                      className="mt-1 h-4 w-4 accent-brand-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
                    />

                    <span className="space-y-1">
                      <span className="block text-sm font-medium text-gray-900">
                        {module.label}
                      </span>
                      <span className="block text-xs text-gray-500">
                        {module.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>

              <p
                className="text-xs text-gray-500"
                aria-live="polite"
              >
                {selectedModules.length} módulos seleccionados
              </p>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
