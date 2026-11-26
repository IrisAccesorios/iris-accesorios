
"use client";

import type { ModulePermissionOption } from
  "@/features/equipo/types/module-permissions.types";

const DASHBOARD_MODULE = "dashboard";

export function withoutDashboardModule(modules: string[]): string[] {
  return modules.filter((code) => code !== DASHBOARD_MODULE);
}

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
  const assignableSelection = withoutDashboardModule(selectedModules);
  const toggleModule = (code: string) => {
    if (disabled || isPrivileged || code === DASHBOARD_MODULE) return;

    const updated = assignableSelection.includes(code)
      ? assignableSelection.filter((item) => item !== code)
      : [...assignableSelection, code];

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
                    className={`flex items-start gap-3 rounded-md border border-gray-200 p-3 ${module.code === DASHBOARD_MODULE ? "cursor-not-allowed bg-gray-50" : "cursor-pointer hover:bg-gray-50"}`}
                  >
                    <input
                      type="checkbox"
                      value={module.code}
                      checked={assignableSelection.includes(module.code)}
                      onChange={() => toggleModule(module.code)}
                      disabled={disabled || module.code === DASHBOARD_MODULE}
                      className="mt-1 h-4 w-4 accent-brand-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
                    />

                    <span className="space-y-1">
                      <span className="block text-sm font-medium text-gray-900">
                        {module.label}
                      </span>
                      <span className="block text-xs text-gray-500">
                        {module.code === DASHBOARD_MODULE
                          ? "Solo los administradores tienen acceso al Dashboard."
                          : module.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>

              <p
                className="text-xs text-gray-500"
                aria-live="polite"
              >
                {assignableSelection.length} módulos seleccionados
              </p>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
