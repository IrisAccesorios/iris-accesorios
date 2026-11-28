export const IRIS_COLORS = [
  { label: "Dorado", value: "Gold", hex: "#D4AF37", aliases: ["Dorado", "Oro"] },
  { label: "Plata", value: "Plata", hex: "#C0C0C0", aliases: ["Silver", "Plateado"] },
  { label: "Oro rosa", value: "Oro rosa", hex: "#B76E79", aliases: ["Rose gold"] },
  { label: "Blanco", value: "Blanco", hex: "#FFFFFF", aliases: ["White"] },
  { label: "Negro", value: "Negro", hex: "#171717", aliases: ["Black"] },
  { label: "Morado", value: "Morado", hex: "#7C3AED", aliases: ["Violeta", "Purple"] },
  { label: "Azul", value: "Azul", hex: "#2563EB", aliases: ["Blue"] },
  { label: "Rojo", value: "Rojo", hex: "#DC2626", aliases: ["Rojos", "Red"] },
  { label: "Rosado", value: "Rosado", hex: "#EC4899", aliases: ["Rosa", "Pink"] },
  { label: "Verde", value: "Verde", hex: "#15803D", aliases: ["Green"] },
  { label: "Amarillo", value: "Amarillo", hex: "#FACC15", aliases: ["Yellow"] },
  { label: "Naranja", value: "Naranja", hex: "#EA580C", aliases: ["Orange"] },
  { label: "Gris", value: "Gris", hex: "#6B7280", aliases: ["Gray", "Grey"] },
  { label: "Café", value: "Café", hex: "#78350F", aliases: ["Marrón", "Brown"] },
  { label: "Beige", value: "Beige", hex: "#E8D7BA", aliases: [] },
  { label: "Transparente", value: "Transparente", hex: "#F0F9FF", aliases: ["Cristal", "Clear"] },
];

export function findIrisColor(value: string) {
  const key = value.trim().toLowerCase();
  return IRIS_COLORS.find((color) =>
    color.hex.toLowerCase() === key ||
    [color.value, ...color.aliases].some((alias) => alias.toLowerCase() === key),
  );
}

export function splitIrisDetails(value: string): string[] {
  return value.split(/\s+y\s+|\s*[+/&;]\s*/i).map((part) => part.trim()).filter(Boolean);
}
