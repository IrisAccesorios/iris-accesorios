
"use client";

import { Info } from "lucide-react";
import { SuccessModal } from "@/components/ui/SuccessModal";

export interface UsuarioAgregadoModalProps {
  isOpen: boolean;
  onClose: () => void;
  usuario: string;
  invitationSent: boolean;
}

export function UsuarioAgregadoModal({
  isOpen,
  onClose,
  usuario,
  invitationSent,
}: UsuarioAgregadoModalProps) {
  return (
    <SuccessModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        invitationSent
          ? "¡Usuario creado e invitación enviada!"
          : "¡Usuario creado correctamente!"
      }
      description={
        invitationSent
          ? "El usuario fue registrado correctamente y se envió una invitación a su correo electrónico."
          : "El usuario fue registrado correctamente, pero no se pudo enviar la invitación por correo electrónico."
      }
      primaryActionLabel="Cerrar"
    >
      <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-4">
        <p className="text-sm font-semibold text-gray-900">
          Información del usuario
        </p>

        <p className="mt-2 text-sm font-medium text-gray-900">
          Usuario:{" "}
          <span className="font-normal text-gray-600">
            {usuario}
          </span>
        </p>

        <p className="mt-2 text-sm text-gray-600">
          Estado de la invitación:{" "}
          <span
            className={
              invitationSent
                ? "font-semibold text-green-700"
                : "font-semibold text-amber-700"
            }
          >
            {invitationSent
              ? "Enviada"
              : "No enviada"}
          </span>
        </p>
      </div>

      <div className="mt-3 flex items-start gap-2 rounded-lg bg-gray-50 p-3 text-xs text-gray-600">
        <Info
          size={14}
          className="mt-0.5 shrink-0 text-gray-400"
        />

        <p>
          {invitationSent
            ? "El usuario deberá revisar su correo electrónico y seguir las instrucciones de la invitación para configurar su acceso al sistema."
            : "La cuenta ya fue creada. No intentes registrarla nuevamente. Un administrador deberá gestionar el reenvío de la invitación mediante el procedimiento disponible."}
        </p>
      </div>
    </SuccessModal>
  );
}
