"use client";

import { SuccessModal } from "@/components/ui/SuccessModal";
import { PasswordRevealBox } from "./PasswordRevealBox";

export interface UsuarioAgregadoModalProps {
  onClose: () => void;
  username: string;
  email: string;
  temporaryPassword: string;
}

export function UsuarioAgregadoModal({
  onClose,
  username,
  email,
  temporaryPassword,
}: UsuarioAgregadoModalProps) {
  return (
    <SuccessModal
      isOpen
      onClose={onClose}
      title="¡Usuario creado correctamente!"
      description="Copia la contraseña temporal antes de cerrar. Se muestra una sola vez y deberá cambiarse al iniciar sesión."
      primaryActionLabel="Cerrar"
    >
      <div className="space-y-2 rounded-lg border border-indigo-100 bg-indigo-50/50 p-4">
        <p className="text-sm font-medium text-gray-900">
          Nombre de usuario <span className="font-normal text-gray-600">{username}</span>
        </p>
        <p className="text-sm font-medium text-gray-900">
          Correo para iniciar sesión <span className="break-words font-normal text-gray-600">{email}</span>
        </p>
        <p className="text-sm font-medium text-gray-900">Contraseña temporal</p>
        <PasswordRevealBox password={temporaryPassword} expiresInHours={null} />
      </div>
    </SuccessModal>
  );
}
