
"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MoreVertical } from "lucide-react";
import type { Branch } from "../types/branches.types";

interface BranchesTableProps {
  branches: Branch[];
  canUpdate: boolean;
  pendingBranchIds: string[];
  onEdit: (branch: Branch) => void;
  onToggleActive: (branch: Branch) => void;
  onTogglePickup: (branch: Branch) => void;
}

interface MenuPosition {
  top?: number;
  bottom?: number;
  right: number;
}

export function BranchesTable({
  branches,
  canUpdate,
  pendingBranchIds,
  onEdit,
  onToggleActive,
  onTogglePickup,
}: BranchesTableProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const [portalReady, setPortalReady] = useState(false);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    if (!openMenuId || !canUpdate) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuId(null);
    };

    const closeOnOutsideClick = () => setOpenMenuId(null);

    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("click", closeOnOutsideClick);

    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("click", closeOnOutsideClick);
    };
  }, [openMenuId, canUpdate]);

  const toggleMenu = (
    event: React.MouseEvent<HTMLButtonElement>,
    branchId: string,
  ) => {
    event.stopPropagation();

    if (!canUpdate) return;

    if (openMenuId === branchId) {
      setOpenMenuId(null);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const menuHeight = 88;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openBelow = spaceBelow >= menuHeight + 8;

    setMenuPosition({
      right: Math.max(8, window.innerWidth - rect.right),
      ...(openBelow
        ? { top: rect.bottom + 4 }
        : { bottom: window.innerHeight - rect.top + 4 }),
    });

    setOpenMenuId(branchId);
  };

  const activeBranch = branches.find(
    (branch) => branch.id === openMenuId,
  );

  return (
    <div className="w-full overflow-visible">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="border-b border-[#DDE1F5]">
          <tr className="bg-brand-secondary text-gray-800">
            <th className="px-4 py-3 font-medium">Código</th>
            <th className="px-4 py-3 font-medium">Nombre</th>
            <th className="px-4 py-3 font-medium">Ubicación</th>
            <th className="px-4 py-3 font-medium">Teléfono</th>

            {canUpdate && (
              <>
                <th className="px-4 py-3 text-center font-medium">
                  Retiro en tienda
                </th>
                <th className="px-4 py-3 text-center font-medium">
                  Acciones
                </th>
              </>
            )}
          </tr>
        </thead>

        <tbody>
          {branches.length === 0 ? (
            <tr>
              <td
                colSpan={canUpdate ? 6 : 4}
                className="px-4 py-10 text-center text-gray-400"
              >
                No hay sucursales registradas.
              </td>
            </tr>
          ) : (
            branches.map((branch) => (
              <tr
                key={branch.id}
                className="border-b border-gray-100 text-gray-700 last:border-0 hover:bg-gray-50/60"
              >
                <td className="px-4 py-3 font-medium text-gray-800">
                  {branch.code}
                </td>

                <td className="px-4 py-3 font-medium text-gray-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{branch.name}</span>
                    {!branch.isActive && (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                        Inactiva
                      </span>
                    )}
                  </div>
                </td>

                <td className="px-4 py-3">
                  <p>{branch.departmentName}</p>
                  <p className="text-xs text-gray-500">
                    {branch.districtName}
                  </p>
                </td>

                <td className="px-4 py-3">
                  {branch.phone || "—"}
                </td>

                {canUpdate && (
                  <>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={(branch.isActive && branch.allowsPickup)}
                        aria-label={`Retiro en tienda para ${branch.name}`}
                        disabled={!branch.isActive || pendingBranchIds.includes(branch.id)}
                        onClick={() => onTogglePickup(branch)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 ${
                          (branch.isActive && branch.allowsPickup)
                            ? "bg-brand-primary"
                            : "bg-gray-300"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                            (branch.isActive && branch.allowsPickup)
                              ? "translate-x-6"
                              : "translate-x-1"
                          }`}
                        />
                      </button>
                    </td>

                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        aria-label={`Acciones para ${branch.name}`}
                        aria-expanded={openMenuId === branch.id}
                        aria-haspopup="menu"
                        onClick={(event) => toggleMenu(event, branch.id)}
                        className="rounded-md p-2 text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                      >
                        <MoreVertical size={20} />
                      </button>
                    </td>
                  </>
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>

      {canUpdate && portalReady && activeBranch && menuPosition &&
        createPortal(
          <div
            role="menu"
            style={{
              position: "fixed",
              zIndex: 9999,
              right: menuPosition.right,
              top: menuPosition.top,
              bottom: menuPosition.bottom,
            }}
            onClick={(event) => event.stopPropagation()}
            className="min-w-36 rounded-lg border border-gray-200 bg-white py-1 text-left shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenuId(null);
                onEdit(activeBranch);
              }}
              className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 focus-visible:bg-gray-100 focus-visible:outline-none"
            >
              Editar
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenuId(null);
                onToggleActive(activeBranch);
              }}
              disabled={pendingBranchIds.includes(activeBranch.id)}
              className={`w-full px-4 py-2 text-left text-sm hover:bg-gray-100 focus-visible:bg-gray-100 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
                activeBranch.isActive ? "text-red-600 hover:bg-red-50" : "text-green-700 hover:bg-green-50"
              }`}
            >
              {activeBranch.isActive ? "Desactivar" : "Reactivar"}
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
