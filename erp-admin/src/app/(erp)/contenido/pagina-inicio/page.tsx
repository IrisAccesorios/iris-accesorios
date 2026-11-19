import Link from "next/link";

const homeSections = [
  {
    title: "Hero banner",
    description: "Imagen principal, título y botón de la portada.",
    href: "/contenido/pagina-inicio/hero-banner",
    type: "hero",
  },
  {
    title: "Logo",
    description: "Imagen o logo de la marca.",
    href: "/contenido/pagina-inicio/logo",
    type: "logo",
  },
  {
    title: "Servicios",
    description: "Lista y detalle de servicios disponibles para clientes.",
    href: "/contenido/pagina-inicio/servicios",
    type: "services",
  },
  {
    title: "Footer",
    description: "Navegación inferior, políticas y datos de contacto.",
    href: "/contenido/pagina-inicio/footer",
    type: "footer",
  },
] as const;

function SectionThumbnail({
  type,
}: {
  type: (typeof homeSections)[number]["type"];
}) {
  if (type === "hero") {
    return (
      <div className="relative h-16 w-24 flex-shrink-0 overflow-hidden rounded-md bg-[#E8E4DC] sm:h-20 sm:w-28">
        <div className="absolute inset-0 bg-gradient-to-br from-[#D8D0C0] via-[#EEEAE2] to-[#C8C0B0]" />
        <div className="relative z-10 flex h-full flex-col justify-end p-2">
          <span className="mb-1 h-1 w-8 rounded-full bg-[#5B6270]/40" />
          <span className="h-1.5 w-14 rounded-full bg-[#5B6270]/60" />
        </div>
      </div>
    );
  }

  if (type === "logo") {
    return (
      <div className="flex h-16 w-24 flex-shrink-0 items-center justify-center rounded-md bg-[#F2F2F2] sm:h-20 sm:w-28">
        <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#2F2F2F] bg-white sm:h-10 sm:w-10">
          <span className="text-xs font-semibold tracking-[0.1em] text-[#2F2F2F]">
            W
          </span>
        </div>
      </div>
    );
  }

  if (type === "services") {
    return (
      <div className="grid h-16 w-24 flex-shrink-0 grid-cols-3 gap-1 rounded-md bg-[#F2F2F2] p-2 sm:h-20 sm:w-28">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="flex flex-col items-center justify-center rounded border border-[#D9DCE3] bg-white"
          >
            <div className="h-2.5 w-2.5 rounded-full bg-[#E5E5E5]" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex h-16 w-24 flex-shrink-0 flex-col justify-center gap-1 rounded-md bg-[#2F2F2F] p-2.5 sm:h-20 sm:w-28">
      <div className="h-1.5 w-10 rounded-full bg-white/70" />
      <div className="mt-1 grid grid-cols-3 gap-1">
        <div className="h-1 rounded-full bg-white/30" />
        <div className="h-1 rounded-full bg-white/30" />
        <div className="h-1 rounded-full bg-white/30" />
      </div>
    </div>
  );
}

export default function HomeContentPage() {
  return (
    <main className="mx-auto w-full max-w-6xl" aria-labelledby="section-title">
      <header className="border-b border-[#B7BBC4] pb-5">
        <p className="mb-2 text-sm text-[#5B6270]">Gestión de Contenido</p>

        <h1
          id="section-title"
          className="erp-page-title"
        >
          Página de inicio
        </h1>

        <p className="erp-page-description">
          Edita el contenido y el orden de las secciones de la página principal.
        </p>
      </header>

      <section
        className="mt-6 flex flex-col divide-y divide-[#E5E7EB] overflow-hidden rounded-lg border border-[#D9DCE3] bg-white shadow-sm"
        aria-label="Secciones editables de la página de inicio"
      >
        {homeSections.map((section) => (
          <article
            key={section.href}
            className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:gap-5 sm:p-5"
          >
            <SectionThumbnail type={section.type} />

            <div className="flex-1">
              <h2 className="text-base font-semibold text-brand-text-oscuro sm:text-lg">
                {section.title}
              </h2>
              <p className="mt-1 text-sm leading-6 text-[#5B6270]">
                {section.description}
              </p>
            </div>

            <Link
              href={section.href}
              aria-label={`Editar ${section.title}`}
              className="inline-flex h-10 w-full items-center justify-center rounded border border-brand-primary bg-white px-6 font-medium text-brand-text-oscuro transition-colors hover:bg-brand-primary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:w-auto"
            >
              Editar
            </Link>
          </article>
        ))}
      </section>
    </main>
  );
}
