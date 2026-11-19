"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { getFirstAllowedRoute } from "@/constants/route-permissions";

export default function ErpEntryPage() {
  const router = useRouter();
  const { user, isAuthenticated, isInitializing, mustChangePassword } = useAuth();

  useEffect(() => {
    if (isInitializing) return;

    if (!isAuthenticated || !user) {
      router.replace("/login");
      return;
    }

    if (mustChangePassword) {
      router.replace("/cambiar-password");
      return;
    }

    router.replace(getFirstAllowedRoute(user.permissions) ?? "/dashboard");
  }, [isInitializing, isAuthenticated, user, mustChangePassword, router]);

  return (
    <main className="grid min-h-dvh place-items-center bg-white">
      <p role="status" className="text-sm text-brand-text-oscuro">
        Verificando sesión...
      </p>
    </main>
  );
}
