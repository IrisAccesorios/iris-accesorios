"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { getFirstAllowedRoute, getRouteAccess } from "@/constants/route-permissions";
import ERPAccessUnavailable from "./ERPAccessUnavailable";

export default function ErpEntryPage() {
  const router = useRouter();
  const { user, isAuthenticated, isInitializing, mustChangePassword } = useAuth();
  const routeAccess = getRouteAccess(user);
  const destination = getFirstAllowedRoute(routeAccess);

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

    if (destination) router.replace(destination);
  }, [isInitializing, isAuthenticated, user, mustChangePassword, destination, router]);

  if (!isInitializing && isAuthenticated && user && !mustChangePassword && !destination) {
    return <ERPAccessUnavailable access={routeAccess} />;
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-white">
      <p role="status" className="text-sm text-brand-text-oscuro">
        Verificando sesión...
      </p>
    </main>
  );
}
