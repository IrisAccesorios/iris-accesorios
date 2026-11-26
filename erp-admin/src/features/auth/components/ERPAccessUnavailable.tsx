"use client";

import { useRouter } from "next/navigation";
import type { RouteAccess } from "@/constants/route-permissions";
import { useAuth } from "@/contexts/AuthContext";

export default function ERPAccessUnavailable({ access }: { access: RouteAccess }) {
  const router = useRouter();
  const { clearSession } = useAuth();
  const message = access.permissions.includes("dashboard:read") && !access.hasDashboardScope
    ? "Tu sesión no tiene alcance de sucursal para acceder al Dashboard."
    : "No tienes permisos asignados para acceder al ERP.";

  async function logout() {
    await clearSession();
    router.replace("/login");
    router.refresh();
  }

  return (
    <main className="grid min-h-screen place-items-center bg-white px-6">
      <section
        role="alert"
        className="w-full max-w-[460px] rounded-xl border border-[#E4E7EC] bg-white p-8 text-center shadow-sm"
      >
        <h1 className="text-xl font-bold text-[#2F2F2F]">
          Acceso no disponible
        </h1>

        <p className="mt-3 text-sm leading-6 text-[#4A4A4A]">
          {message}
        </p>

        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 h-11 rounded-lg bg-[#55B559] px-6 font-semibold text-white hover:brightness-95"
        >
          Reintentar
        </button>

        <button
          type="button"
          onClick={() => void logout()}
          className="ml-3 h-11 rounded-lg border border-[#1C21D1] px-6 font-semibold text-[#1C21D1]"
        >
          Cerrar sesión
        </button>
      </section>
    </main>
  );
}
