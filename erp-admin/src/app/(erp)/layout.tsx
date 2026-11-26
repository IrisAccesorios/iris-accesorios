"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import Sidebar from "@/components/layout/sidebar/Sidebar";
import Topbar from "@/components/layout/topbar/Topbar";
import { canAccessRoute, getFirstAllowedRoute, getRouteAccess } from "@/constants/route-permissions";
import { useAuth } from "@/contexts/AuthContext";
import ERPAccessUnavailable from "@/features/auth/components/ERPAccessUnavailable";

export default function ERPLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated, isInitializing, mustChangePassword } = useAuth();

  const routeAccess = useMemo(() => getRouteAccess(user), [user]);
  const hasRoutePermission = canAccessRoute(pathname, routeAccess);
  const fallbackRoute = hasRoutePermission ? null : getFirstAllowedRoute(routeAccess);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const canShowERP = !isInitializing && isAuthenticated && user && !mustChangePassword && hasRoutePermission;
  const isDrawerOpen = Boolean(canShowERP && isSidebarOpen);

  useEffect(() => {
    setIsSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isDrawerOpen) return;

    const desktop = window.matchMedia("(min-width: 64rem)");
    if (desktop.matches) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsSidebarOpen(false);
        document.getElementById("erp-sidebar-toggle")?.focus();
      }
    }

    function handleResize(event: MediaQueryListEvent) {
      if (event.matches) setIsSidebarOpen(false);
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    desktop.addEventListener("change", handleResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      desktop.removeEventListener("change", handleResize);
    };
  }, [isDrawerOpen]);

  useEffect(() => {
    if (isInitializing) return;

    if (!isAuthenticated || !user) {
      router.replace("/login");
    } else if (mustChangePassword) {
      router.replace("/cambiar-password");
    } else if (fallbackRoute) {
      router.replace(fallbackRoute);
    }
  }, [fallbackRoute, isAuthenticated, isInitializing, mustChangePassword, router, user]);

  if (isInitializing || !isAuthenticated || !user || mustChangePassword || fallbackRoute) {
    return <ERPLayoutLoading />;
  }

  if (!hasRoutePermission) {
    return <ERPAccessUnavailable access={routeAccess} />;
  }

  return (
    <div className="flex min-h-screen min-w-0 bg-white">
      <Sidebar
        routeAccess={routeAccess}
        isOpen={isDrawerOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
        <Topbar
          userName={user.nombre}
          routeAccess={routeAccess}
          isSidebarOpen={isDrawerOpen}
          onMenuClick={() => setIsSidebarOpen(true)}
        />

        <section className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </section>
      </main>
    </div>
  );
}

function ERPLayoutLoading() {
  return (
    <main
      className="grid min-h-screen place-items-center bg-white"
      role="status"
      aria-label="Validando sesión"
    >
      <div className="flex flex-col items-center gap-3">
        <div className="size-8 animate-spin rounded-full border-4 border-gray-200 border-t-[#55B559]" />

        <p className="text-sm text-[#4A4A4A]">
          Validando sesión...
        </p>
      </div>
    </main>
  );
}
