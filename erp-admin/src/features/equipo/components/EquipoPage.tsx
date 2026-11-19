"use client";
import ModuleHeader from "@/components/ui/ModuleHeader";

import { useState } from "react";
import { AlertCircle, Eye, KeyRound } from "lucide-react";
import { Pause, Trash2 } from "lucide-react";
import { Table } from "@/components/ui/Table";
import { SearchBar } from "@/components/ui/SearchBar";
import { Pagination } from "@/components/ui/Pagination";
import { Modal } from "@/components/ui/Modal";
import { SuccessModal } from "@/components/ui/SuccessModal";
import { StatusDot } from "@/components/ui/StatusDot";
import { AgregarPersonaModal, type AgregarPersonaResult } from "@/features/equipo/components/AgregarPersonaModal";
import { EditarUsuarioModal } from "@/features/equipo/components/EditarUsuarioModal";
import { UsuarioAgregadoModal } from "@/features/equipo/components/UsuarioAgregadoModal";
import { ContrasenaTemporalModal } from "@/features/equipo/components/ContrasenaTemporalModal";
import { ESTADO_COLABORADOR_CONFIG, type Colaborador } from "@/features/equipo/types";
import { useEquipoTable } from "@/features/equipo/hooks/useEquipoTable";
import { useGenerateTemporaryPassword } from "@/features/equipo/hooks/useGenerateTemporaryPassword";
import {BulkActionConfirmModal,type BulkActionType,} from "@/features/equipo/components/BulkActionConfirmModal";

import { Toast } from "@/components/ui/Toast";

import {
  UnlockUserModal,
  type UnlockOption,
} from "@/features/equipo/components/UnlockUserModal";

import { useUnlockUser } from "@/features/equipo/hooks/useUnlockUser";

import { useUnlockAndResetPassword } from "@/features/equipo/hooks/useUnlockAndResetPassword";

import { useBulkUserActions } from "@/features/equipo/hooks/useBulkUserActions";

// Arma el título y la descripción del Toast con la concordancia correcta en
// singular ("El usuario fue desactivado...") vs plural ("Los 3 usuarios
// fueron desactivados...").
function buildBulkActionToastText(action: BulkActionType, count: number) {
  const isSingular = count === 1;
  const isDeactivate = action === "deactivate";

  const title = isDeactivate
    ? isSingular
      ? "Usuario desactivado"
      : "Usuarios desactivados"
    : isSingular
      ? "Usuario eliminado"
      : "Usuarios eliminados";

  const participio = isDeactivate
    ? isSingular
      ? "desactivado"
      : "desactivados"
    : isSingular
      ? "eliminado"
      : "eliminados";

  const sujeto = isSingular ? "El usuario" : `Los ${count} usuarios`;
  const verbo = isSingular ? "fue" : "fueron";

  return { title, description: `${sujeto} ${verbo} ${participio} correctamente.` };
}

export default function EquipoPage() {
  const {
    data,
    isLoading,
    error,
    refetch,
    searchInput,
    setSearchInput,
    page,
    setPage,
    totalPages,
    selected,
    setSelected,
    selectedColaborador,
    openDetalle,
    closeDetalle,
  } = useEquipoTable();

    const tableData = data;
    const tableError = error;
    const tableLoading = isLoading;

    const selectedUsers = tableData.filter((colaborador) =>
      selected.has(colaborador.id)
    );

      const {
        generatePassword,
        isLoading: isGeneratingPassword,
        error: generatePasswordError,
        clearError: clearGeneratePasswordError,
      } = useGenerateTemporaryPassword();

      const {
      unlockUser,
      isLoading: isUnlocking,
      error: unlockError,
      clearError: clearUnlockError,
    } = useUnlockUser();

    const {
      unlockAndResetPassword,
      isLoading: isUnlockingAndResetting,
      error: unlockAndResetError,
      clearError: clearUnlockAndResetError,
    } = useUnlockAndResetPassword();

    const {
  deactivateSelectedUsers,
  deleteSelectedUsers,
  isLoading: isBulkActionLoading,
  error: bulkActionError,
  clearError: clearBulkActionError,
} = useBulkUserActions();


  // Puntos de entrada / modales de T-06
  const [agregarOpen, setAgregarOpen] = useState(false);
  const [editarColaborador, setEditarColaborador] = useState<Colaborador | null>(null);
  const [usuarioAgregado, setUsuarioAgregado] = useState<AgregarPersonaResult | null>(null);
  const [contrasenaTemporal, setContrasenaTemporal] = useState<{ usuario: string; contrasenaTemporal: string } | null>(
    null
  );
  const [cambiosGuardadosNombre, setCambiosGuardadosNombre] = useState<string | null>(null);


const [bulkAction, setBulkAction] = useState<BulkActionType | null>(null);



  const handleAgregarPersonaSuccess = (result: AgregarPersonaResult) => {
    setUsuarioAgregado(result);
    refetch();
  };

  const handleEditarSuccess = (nombre: string) => {
    setCambiosGuardadosNombre(nombre);
    refetch();
  };

  const handleEditarDesdeDetalle = () => {
    if (!selectedColaborador) return;
    setEditarColaborador(selectedColaborador);
    closeDetalle();
  };

  const handleGenerarContrasena =
    async (): Promise<void> => {
      if (!selectedColaborador) {
        return;
      }

      clearGeneratePasswordError();

      const generatedPassword =
        await generatePassword(selectedColaborador.id);

      if (!generatedPassword) {
        return;
      }

      setContrasenaTemporal({
        usuario: selectedColaborador.nombre,
        contrasenaTemporal: generatedPassword,
      });

      closeDetalle();
    };

      const handleUnlockUser = async (
    option: UnlockOption,
  ): Promise<void> => {
    if (!usuarioBloqueado) {
      return;
    }

    try {
      clearUnlockError();
      clearUnlockAndResetError();

      if (option === "desbloquear") {
        await unlockUser(usuarioBloqueado.id);

        setToast({
          title: "Usuario desbloqueado",
          description: `${usuarioBloqueado.nombre} fue desbloqueado correctamente.`,
        });

        setUsuarioBloqueado(null);
        refetch();
        return;
      }

      const response =
        await unlockAndResetPassword(
          usuarioBloqueado.id,
        );

      setContrasenaTemporal({
        usuario: usuarioBloqueado.nombre,
        contrasenaTemporal:
          response.temporaryPassword,
      });

      setUsuarioBloqueado(null);
      refetch();
    } catch (error) {
      console.error(error);
    }
  };


const handleConfirmBulkAction =
  async (): Promise<void> => {
    if (!bulkAction || selectedUsers.length === 0) {
      return;
    }

    const actionToExecute = bulkAction;

    const userIds = selectedUsers.map(
      (user) => String(user.id),
    );

    try {
      clearBulkActionError();

      const result =
        actionToExecute === "deactivate"
          ? await deactivateSelectedUsers(userIds)
          : await deleteSelectedUsers(userIds);

      const affectedCount =
        result.successfulIds.length;

      // Primero cerrar y limpiar la interfaz.
      setBulkAction(null);
      setSelected(new Set());

      if (affectedCount > 0) {
        setToast(
          buildBulkActionToastText(
            actionToExecute,
            affectedCount,
          ),
        );
      }

      // Luego refrescar la tabla.
      refetch();
    } catch {
      // El hook ya guarda el error.
    }
  };

const [usuarioBloqueado, setUsuarioBloqueado] =
  useState<Colaborador | null>(null);

const [toast, setToast] = useState<{
  title: string;
  description: string;
} | null>(null);

  return (
    <>
    <ModuleHeader title="Equipo" description="Administra las personas, los roles y los accesos al ERP." />
    <div className="rounded-xl border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center justify-end gap-4 border-b border-gray-200 px-6 py-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setAgregarOpen(true)}
            className="whitespace-nowrap rounded-md bg-brand-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
          >
            Agregar persona
          </button>
          <SearchBar value={searchInput} onChange={setSearchInput} />
        </div>
      </div>

      {tableError ? (
        <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <AlertCircle className="text-red-500" size={32} />
          <p className="text-sm text-gray-600">{tableError}</p>
          <button
            type="button"
            onClick={refetch}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
          >
            Reintentar
          </button>
        </div>
      ) : (
        <Table<Colaborador>
          columns={[
            { key: "nombre", header: "Nombre", accessor: (c) => c.nombre, sortable: false },
            { key: "correo", header: "Correo", accessor: (c) => c.correo },
            { key: "rol", header: "Rol", accessor: (c) => c.rol },
            {
              key: "estado",
              header: "Estado",
              accessor: (c) => {
                const config = ESTADO_COLABORADOR_CONFIG[c.estado];
                return <StatusDot label={config.label} tone={config.tone} icon={config.icon} />;
              },
            },
            { key: "fecha", header: "Fecha", accessor: (c) => c.fecha, sortable: false },
          ]}
          data={tableData}
          rowKey={(c) => c.id}
          isLoading={tableLoading}
          selectable
          selectedRows={selected}
          onSelectionChange={setSelected}
          actions={[
            {
              icon: Eye,
              label: "Ver detalle",
              onClick: openDetalle,
              show: (colaborador) =>
                colaborador.estado !== "bloqueado_intento",
            },
            {
              icon: KeyRound,
              label: "Desbloquear usuario",
              onClick: (colaborador) => {
                setUsuarioBloqueado(colaborador);
              },
              show: (colaborador) =>
                colaborador.estado === "bloqueado_intento",
              className: "text-[#F59E0B] hover:bg-amber-50",
            },
          ]}            

          bulkActions={(selectedCount) => (
            <>
              <button
                type="button"
                onClick={() =>
                  setBulkAction("deactivate")
                }
                disabled={
                  selectedCount === 0 ||
                  isBulkActionLoading
                }
                className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border border-brand-primary bg-white px-2.5 text-[14px] font-normal text-black transition-colors hover:bg-brand-secondary disabled:cursor-not-allowed disabled:border-gray-300 disabled:text-gray-400 disabled:opacity-50 disabled:hover:bg-white sm:min-h-9 sm:w-[118px] sm:flex-none"
              >
                <Pause
                  size={15}
                  strokeWidth={1.5}
                  className="shrink-0"
                />
                <span>Desactivar</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setBulkAction("delete")
                }
                disabled={
                  selectedCount === 0 ||
                  isBulkActionLoading
                }
                className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border border-brand-primary bg-white px-2.5 text-[14px] font-normal text-black transition-colors hover:bg-brand-secondary disabled:cursor-not-allowed disabled:border-gray-300 disabled:text-gray-400 disabled:opacity-50 disabled:hover:bg-white sm:min-h-9 sm:w-[108px] sm:flex-none"
              >
                <Trash2
                  size={15}
                  strokeWidth={1.5}
                  className="shrink-0"
                />
                <span>Eliminar</span>
              </button>
            </>
          )}

          emptyMessage={
            searchInput.trim()
              ? `No se encontraron colaboradores para "${searchInput.trim()}".`
              : "Todavía no hay colaboradores registrados."
          }
        />
      )}

      {!tableError && (
      <Pagination
        currentPage={page}
        totalPages={totalPages}
        onPageChange={setPage}
      />
    )}

      {/* Detalle (solo lectura) */}
<Modal
  isOpen={selectedColaborador !== null}
  onClose={closeDetalle}
  title="Detalles del Colaborador"
  fields={
    selectedColaborador
      ? [
          { label: "Nombre Completo", value: selectedColaborador.nombre },
          { label: "Correo Electrónico", value: selectedColaborador.correo },
          { label: "Rol", value: selectedColaborador.rol },
          { label: "Estado", value: ESTADO_COLABORADOR_CONFIG[selectedColaborador.estado].label },
          { label: "Fecha de Registro", value: selectedColaborador.fecha },
        ]
      : []
  }
      footer={
        <div className="w-full space-y-4 pt-4">
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center sm:gap-5">
            <button
              type="button"
              onClick={() => {
                clearGeneratePasswordError();
                closeDetalle();
              }}
              disabled={isGeneratingPassword}
              className="w-full rounded-md border border-brand-primary px-3 py-2 text-sm font-medium text-[#030303] transition-colors hover:bg-brand-secondary disabled:cursor-not-allowed disabled:opacity-60 sm:w-36"
            >
              Cancelar
            </button>

            <button
              type="button"
              onClick={handleGenerarContrasena}
              disabled={isGeneratingPassword}
              className="min-h-10 w-full rounded-md bg-brand-primary px-3 py-2 text-sm font-medium leading-5 text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60 sm:w-72"
            >
              {isGeneratingPassword
                ? "Generando..."
                : "Generar contraseña temporal"}
            </button>

            <button
              type="button"
              onClick={handleEditarDesdeDetalle}
              disabled={isGeneratingPassword}
              className="w-full rounded-md bg-brand-primary px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60 sm:w-36"
            >
              Editar
            </button>
          </div>

          {generatePasswordError && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {generatePasswordError}
            </div>
          )}
        </div>
      }
/>

{generatePasswordError && (
  <div
    role="alert"
    className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
  >
    {generatePasswordError}
  </div>
)}

      {/* Agregar persona */}
      <AgregarPersonaModal isOpen={agregarOpen} onClose={() => setAgregarOpen(false)} onSuccess={handleAgregarPersonaSuccess} />

      {/* Editar (desde el ícono de la tabla o desde el botón "Editar" del detalle) */}
      <EditarUsuarioModal
        isOpen={editarColaborador !== null}
        onClose={() => setEditarColaborador(null)}
        colaborador={editarColaborador}
        onSuccess={handleEditarSuccess}
      />

          <UnlockUserModal
      isOpen={usuarioBloqueado !== null}
      onClose={() => {
        clearUnlockError();
        clearUnlockAndResetError();
        setUsuarioBloqueado(null);
      }}
      nombreUsuario={
        usuarioBloqueado?.nombre ?? ""
      }
      onConfirm={handleUnlockUser}
      isLoading={
        isUnlocking ||
        isUnlockingAndResetting
      }
      error={
        unlockError ??
        unlockAndResetError
      }
    />

      {/* Resultado de creación e invitación del usuario */}
      <UsuarioAgregadoModal
        isOpen={usuarioAgregado !== null}
        onClose={() => setUsuarioAgregado(null)}
        usuario={usuarioAgregado?.usuario ?? ""}
        invitationSent={usuarioAgregado?.invitationSent ?? false}
      />

      {/* Éxito: contraseña temporal generada */}
      <ContrasenaTemporalModal
        isOpen={contrasenaTemporal !== null}
        onClose={() => setContrasenaTemporal(null)}
        usuario={contrasenaTemporal?.usuario ?? ""}
        contrasenaTemporal={contrasenaTemporal?.contrasenaTemporal ?? ""}
      />

      {/* Éxito: cambios guardados (edición) — no tenía componente propio en T-05, es el SuccessModal genérico */}
      <SuccessModal
        isOpen={cambiosGuardadosNombre !== null}
        onClose={() => setCambiosGuardadosNombre(null)}
        title="¡Cambios guardados con éxito!"
        description={
          cambiosGuardadosNombre
            ? `La información de ${cambiosGuardadosNombre} se ha actualizado correctamente.`
            : ""
        }
      />

        {/* Confirmación de acciones masivas */}
        <BulkActionConfirmModal
          isOpen={bulkAction !== null}
          action={bulkAction ?? "deactivate"}
          users={selectedUsers}
          isLoading={isBulkActionLoading}
          onClose={() => {
            setBulkAction(null);
            setSelected(new Set());
          }}
          onConfirm={handleConfirmBulkAction}
        />

        {bulkActionError && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {bulkActionError}
          </div>
        )}
        
        <Toast
          isOpen={toast !== null}
          title={toast?.title ?? ""}
          description={toast?.description ?? ""}
          onClose={() => setToast(null)}
        />

    </div>
    </>
  );
}
