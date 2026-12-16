import { z } from "zod";

export const TAXPAYER_TYPES = [
  "NATURAL", "JURIDICA", "PERSONA_NATURAL", "PERSONA_JURIDICA",
  "PEQUENO_CONTRIBUYENTE", "MEDIANO_CONTRIBUYENTE", "GRAN_CONTRIBUYENTE",
  "PEQUENO", "MEDIANO", "GRANDE", "NO_CONTRIBUYENTE", "OTRO",
] as const;

export const supplierSchema = z.object({
  companyName: z.string().trim()
    .min(2, "El nombre de la empresa debe tener al menos 2 caracteres")
    .max(150, "El nombre de la empresa no puede exceder 150 caracteres"),
  contactName: z.string().trim().refine(
    (value) => value === "" || (value.length >= 2 && value.length <= 150),
    "El contacto debe tener entre 2 y 150 caracteres",
  ),
  phone: z.string().trim().refine(
    (value) => value === "" || /^(?:\+503[\s-]?)?[267]\d{3}[\s-]?\d{4}$/.test(value),
    "El telefono debe ser un numero valido de El Salvador",
  ),
  email: z.string().trim().refine(
    (value) => value === "" || z.string().email().safeParse(value).success,
    "El correo electronico no tiene un formato valido",
  ).refine(
    (value) => value.length <= 150,
    "El correo electronico no puede exceder 150 caracteres",
  ),
  address: z.string().trim().max(100, "La direccion no puede exceder 100 caracteres"),
  nrc: z.string().trim().refine(
    (value) => value === "" || /^(?:\d{1,7}-\d|\d{2,8})$/.test(value),
    "El NRC no tiene un formato valido",
  ),
  taxpayerType: z.string().trim().refine(
    (value) => value === "" || TAXPAYER_TYPES.includes(value as (typeof TAXPAYER_TYPES)[number]),
    "El tipo de contribuyente no es valido",
  ),
  nit: z.string().trim().refine(
    (value) => value === "" || /^(?:(?:\d{4}-\d{6}-\d{3}-\d|\d{14})|(?:\d{8}-\d|\d{9}))$/.test(value),
    "El NIT no tiene un formato valido",
  ),
  economicActivity: z.string().trim().refine(
    (value) => value === "" || (value.length >= 2 && value.length <= 200),
    "La actividad economica debe tener entre 2 y 200 caracteres",
  ),
});

export type SupplierForm = z.infer<typeof supplierSchema>;
