const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();

if (!apiUrl) {
  throw new Error("Configura NEXT_PUBLIC_API_URL con la URL de la API del ecommerce.");
}

export const API_BASE_URL = apiUrl.replace(/\/+$/, "");

export const API_ORIGIN = API_BASE_URL.replace(/\/api\/v1$/, "");
