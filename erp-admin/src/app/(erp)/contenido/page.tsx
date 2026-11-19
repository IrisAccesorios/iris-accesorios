"use client";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";

const contentSections = [
  {
    title: "Página de inicio",
    description: "Configuración visual, orden de bloques y contenido.",
    href: "/contenido/pagina-inicio",
  },
  {
    title: "Sobre nosotros",
    description: "Información sobre la marca y su historia.",
    href: "/contenido/sobre-nosotros",
  },
  {
    title: "Términos y condiciones",
    description: "Reglas legales de uso para el sitio web.",
    href: "/contenido/terminos-condiciones",
  },
  {
    title: "Políticas de privacidad",
    description: "Cómo recopilamos y usamos tus datos.",
    href: "/contenido/politicas-privacidad",
  },
] as const;

export default function ContentManagementPage() {
  const { user } = useAuth();
  const canReadBranches = user?.permissions?.includes("branches:read") ?? false;
  return (
    <main className="mx-auto w-full max-w-6xl" aria-labelledby="content-title">
      <header className="border-b border-[#B7BBC4] pb-5">
        <h1 id="content-title" className="erp-page-title">
          Contenido
        </h1>
        <p className="erp-page-description">
          Administra y actualiza el contenido de tu sitio web.
        </p>
      </header>

      <section className="mt-5 space-y-5" aria-label="Secciones de Gestión de Contenido">
        {contentSections.map((section) => (
          <article
            key={section.href}
            className="flex flex-col gap-5 bg-[#F7F7F8] px-6 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8"
          >
            <div>
              <h2 className="text-base font-semibold text-brand-text-oscuro sm:text-lg">
                {section.title}
              </h2>
              <p className="mt-1 text-sm text-[#2F2F2F] sm:text-base">
                {section.description}
              </p>
            </div>

            <Link
              href={section.href}
              aria-label={`Editar ${section.title}`}
              className="inline-flex h-11 w-full shrink-0 items-center justify-center rounded border border-brand-primary bg-white px-7 font-medium text-brand-text-oscuro transition-colors hover:bg-brand-primary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:w-auto"
            >
              Editar
            </Link>
          </article>
        ))}
        {canReadBranches && (
          <article className="flex flex-col gap-5 bg-[#F7F7F8] px-6 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div>
              <h2 className="text-base font-semibold text-brand-text-oscuro sm:text-lg">
                Sucursales y retiro en tienda
              </h2>
              <p className="mt-1 text-sm text-[#2F2F2F] sm:text-base">
                Administra los locales donde tus clientes pueden recoger sus pedidos
              </p>
            </div>
            <Link
              href="/contenido/sucursales"
              aria-label="Editar Sucursales y retiro en tienda"
              className="inline-flex h-11 w-full shrink-0 items-center justify-center rounded border border-brand-primary bg-white px-7 font-medium text-brand-text-oscuro transition-colors hover:bg-brand-primary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:w-auto"
            >
              Editar
            </Link>
          </article>
        )}
      </section>
    </main>
  );
}
