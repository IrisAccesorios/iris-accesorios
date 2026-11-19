import { CheckCircle2, LockKeyhole, MinusCircle } from "lucide-react";
import type { StatusTone } from "@/components/ui/StatusDot";
import type { SelectOption } from "@/components/ui/Select";
import type { EstadoColaborador } from "../types/colaborador.types";

interface EstadoConfig {
  label: string;
  tone: StatusTone;
  icon: typeof CheckCircle2;
}

export const ESTADO_COLABORADOR_CONFIG: Record<
  EstadoColaborador,
  EstadoConfig
> = {
  activo: {
    label: "Activo",
    tone: "success",
    icon: CheckCircle2,
  },
  desactivado: {
    label: "Desactivado",
    tone: "neutral",
    icon: MinusCircle,
  },
  bloqueado_intento: {
    label: "Bloqueado",
    tone: "danger",
    icon: LockKeyhole,
  },
};

export const ESTADO_EDITABLE_OPTIONS: SelectOption[] = [
  { value: "activo", label: "Activo" },
  { value: "desactivado", label: "Desactivado" },
];
