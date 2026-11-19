import type { NextConfig } from "next";

const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
if (!apiUrl) {
  throw new Error("Configura NEXT_PUBLIC_API_URL con la URL de la API del ecommerce.");
}

const apiProtocol = new URL(apiUrl).protocol;
if (apiProtocol !== "http:" && apiProtocol !== "https:") {
  throw new Error("NEXT_PUBLIC_API_URL debe usar http:// o https://.");
}

if (process.env.VERCEL === "1" && apiProtocol !== "https:") {
  throw new Error("Configura NEXT_PUBLIC_API_URL con la URL HTTPS de la API para desplegar en Vercel.");
}

const uploadPatterns: NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> = [];
for (const value of [process.env.NEXT_PUBLIC_MEDIA_ORIGIN, apiUrl]) {
  if (!value?.trim()) continue;
  const url = new URL(value.trim());
  if (url.protocol !== "http:" && url.protocol !== "https:") continue;
  uploadPatterns.push({
    protocol: url.protocol === "https:" ? "https" : "http",
    hostname: url.hostname,
    port: url.port,
    pathname: "/uploads/**",
  });
}

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      ...uploadPatterns,
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
};

export default nextConfig;
