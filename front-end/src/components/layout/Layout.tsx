"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { CartProvider } from "@/contexts/CartContext";
import {
  readAuthSessionIdentity,
  subscribeToAuthSession,
} from "@/lib/auth-session";
import LegalReacceptance from "@/features/legal-acceptance/LegalReacceptance";
import { usePathname } from "next/navigation";
import Header from "./Header";
import Footer from "./Footer";

type LayoutProps = {
  children: ReactNode;
};

const authenticationRoutes = ["/login", "/registro", "/recuperar-contrasena"] as const;

function isAuthenticationRoute(pathname: string) {
  return authenticationRoutes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

export default function Layout({ children }: LayoutProps) {
  const pathname = usePathname();
  const usesAuthenticationLayout = isAuthenticationRoute(pathname);
  const sessionIdentity = useSyncExternalStore(
    subscribeToAuthSession,
    readAuthSessionIdentity,
    () => null,
  );

  return (
    <CartProvider key={sessionIdentity ?? "anonymous"}>
      <div className="flex min-h-screen flex-col bg-background">
        {usesAuthenticationLayout ? null : <Header />}

        <main className="flex-1">
          {sessionIdentity && !usesAuthenticationLayout &&
            !["/checkout", "/terminos-condiciones", "/politicas-privacidad"].includes(pathname) && <LegalReacceptance />}
          {children}
        </main>

        {usesAuthenticationLayout ? null : <Footer />}
      </div>
    </CartProvider>
  );
}
