"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import {
  AUTH_SESSION_CHANGED_EVENT,
  clearAuthSession,
  readAuthSessionIdentity,
} from "@/lib/auth-session";
import { logoutUser } from "@/services/auth/auth.service";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { PortalNavigation } from "./PortalNavigation";

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(AUTH_SESSION_CHANGED_EVENT, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, listener);
  };
}

export function CustomerPortal({ children }: { children: ReactNode }) {
  const router = useRouter();
  const logoutRequestRef = useRef<Promise<unknown> | null>(null);
  const [logoutTrigger, setLogoutTrigger] = useState<HTMLButtonElement | null>(null);
  const sessionIdentity = useSyncExternalStore(
    subscribe,
    readAuthSessionIdentity,
    () => null,
  );

  useEffect(() => {
    if (sessionIdentity === null && !logoutRequestRef.current) {
      router.replace("/login");
    }
  }, [router, sessionIdentity]);

  const handleLogout = useCallback(() => {
    if (logoutRequestRef.current) return;

    const logoutRequest = logoutUser();
    logoutRequestRef.current = logoutRequest;

    // Complete the session-driven remount before choosing the logout destination.
    flushSync(() => {
      clearAuthSession();
    });
    router.replace("/");

    void logoutRequest.catch(() => undefined);
  }, [router]);

  if (!sessionIdentity) {
    return <p role="status" className="px-6 py-12 text-center text-[#4A4A4A]">Comprobando sesión...</p>;
  }

  return (
    <div
      key={sessionIdentity}
      className="mx-auto grid max-w-[1440px] gap-8 px-5 py-8 sm:px-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-12 lg:py-14"
    >
      <PortalNavigation onLogout={(event) => setLogoutTrigger(event.currentTarget)} />
      <div className="min-w-0 text-[#4A4A4A]">{children}</div>
      <ConfirmDialog
        isOpen={logoutTrigger !== null}
        title="¿Cerrar sesión?"
        description="¿Estás seguro de que deseas cerrar tu sesión?"
        confirmLabel="Cerrar sesión"
        variant="danger"
        returnFocusTo={logoutTrigger}
        onConfirm={handleLogout}
        onCancel={() => setLogoutTrigger(null)}
      />
    </div>
  );
}
