import { z } from "zod";

export const loginSchema = z.object({
  usuario: z
    .string()
    .trim()
    .min(1, "El correo electrónico es obligatorio.")
    .email("El correo electrónico no es válido."),

  password: z
    .string()
    .min(1, "La contraseña es obligatoria.")
    .min(
      6,
      "La contraseña debe tener al menos 6 caracteres.",
    ),
});

export type LoginFormValues = z.infer<typeof loginSchema>;
