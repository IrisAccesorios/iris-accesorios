import type { Metadata } from "next";
import { Inter, Fredoka } from "next/font/google";

import Layout from "@/components/layout/Layout";

import "./globals.css";

const fredoka = Fredoka({
  variable: "--font-fredoka",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Iris Accesorios | Tienda en línea",
  description:
    "Descubre productos  y compra en línea.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" data-theme="iris" className="h-full antialiased">
      <body className={`${fredoka.variable} ${inter.variable} min-h-full font-sans`}>
        <Layout>{children}</Layout>
      </body>
    </html>
  );
}
