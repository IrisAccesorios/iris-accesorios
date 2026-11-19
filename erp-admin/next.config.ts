import type { NextConfig } from "next";

const apiUrl = process.env.BACKEND_API_URL?.trim();
if (process.env.VERCEL === "1" && !apiUrl?.startsWith("https://")) {
  throw new Error("Configura BACKEND_API_URL con la URL HTTPS de la API para desplegar en Vercel.");
}

const uploadPatterns: NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> = [];
for (const value of [process.env.NEXT_PUBLIC_BACKEND_URL, apiUrl]) {
  if (!value?.trim()) continue;
  const url = new URL(value.trim());
  if (url.protocol !== "https:") continue;
  uploadPatterns.push({ protocol: "https", hostname: url.hostname, port: url.port, pathname: "/uploads/**" });
}

const mediaOrigin = process.env.NEXT_PUBLIC_BACKEND_URL?.trim() ||
  (apiUrl ? new URL(apiUrl).origin : undefined);

const nextConfig: NextConfig = {
  ...(mediaOrigin ? { env: { NEXT_PUBLIC_BACKEND_URL: mediaOrigin } } : {}),
  images: {
    remotePatterns: [
      ...uploadPatterns,
      {
        protocol: "http",
        hostname: "localhost",
        port: "3000",
        pathname: "/uploads/**",
      },
    ],
  },
};

export default nextConfig;
