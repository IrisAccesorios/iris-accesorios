import { z } from "zod";

export const changePasswordSchema = z
  .object({
    temporaryPassword: z
      .string()
      .min(1, "La contraseña temporal es obligatoria."),
    newPassword: z
      .string()
      .min(8, "La nueva contraseña debe tener al menos 8 caracteres.")
      .regex(/[A-Z]/, "Debe incluir una letra mayúscula.")
      .regex(/[a-z]/, "Debe incluir una letra minúscula.")
      .regex(/\d/, "Debe incluir un número.")
      .regex(
        /[^A-Za-z0-9]/,
        "Debe incluir un carácter especial.",
      ),
    confirmPassword: z.string().min(
      1,
      "Debe confirmar la nueva contraseña.",
    ),
  })
  .refine(
    (values) =>
      values.newPassword === values.confirmPassword,
    {
      path: ["confirmPassword"],
      message: "Las contraseñas no coinciden.",
    },
  );

export type ChangePasswordForm = z.infer<
  typeof changePasswordSchema
>;
