export type EstadoColaborador = "activo" | "desactivado" | "bloqueado_intento";

export interface Colaborador {
  id: string;
  nombre: string;
  correo: string;
  roleId: string;
  rol: string;
  estado: EstadoColaborador;
  fecha: string;
}
