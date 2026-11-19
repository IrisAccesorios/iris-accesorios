import type { Metadata, Viewport } from "next";
import { Montserrat, Poppins } from "next/font/google";

import { AuthProvider } from "@/contexts/AuthContext";
import { AccountAccessListener } from "@/features/auth/components/AccountAccessListener";

import "./globals.css";

const montserrat = Montserrat({
  subsets: ["latin"],
  variable: "--font-montserrat",
  weight: ["400", "500", "600", "700"],
});

const poppins = Poppins({
  subsets: ["latin"],
  variable: "--font-poppins",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Iris Accesorios",
  description: "Sistema ERP",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${montserrat.variable} ${poppins.variable}`}
    >
      <body>
        <AuthProvider>
          <AccountAccessListener />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
