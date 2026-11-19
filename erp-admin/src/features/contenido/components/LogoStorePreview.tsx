import Image from "next/image";
import { ChevronDown, Search, ShoppingCart, UserRound } from "lucide-react";

type LogoStorePreviewProps = {
  headerLogo: string | null;
  footerLogo: string | null;
  footerIsLocalLogo?: boolean;
};

export default function LogoStorePreview({
  headerLogo,
  footerLogo,
  footerIsLocalLogo = false,
}: LogoStorePreviewProps) {
  return (
    <section aria-labelledby="logo-preview-title" className="border-b border-[#B7BBC4] pb-8 sm:pb-10">
      <h2
        id="logo-preview-title"
        className="text-xl font-medium text-[#4A4A4A] sm:text-2xl"
      >
        Vista previa
      </h2>

      <div className="mt-6 overflow-hidden rounded-sm border border-[#E5E7EB] sm:mt-8">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-5 bg-[#F7F7F8] px-4 py-5 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-6 xl:grid-cols-[140px_minmax(110px,1fr)_minmax(180px,360px)_auto]">
          <div className="relative h-11 w-28 sm:h-12 sm:w-36">
            {headerLogo ? (
              <Image
                src={headerLogo}
                alt="Logo principal en la navegación de la tienda"
                fill
                unoptimized
                className="object-contain object-left"
              />
            ) : (
              <span className="flex h-full items-center text-xs text-[#667085]">Sin logo configurado</span>
            )}
          </div>

          <div className="col-start-1 row-start-2 flex items-center gap-4 text-sm font-medium text-[#4A4A4A] sm:col-start-2 sm:row-start-1 sm:justify-center sm:text-base">
            <span>Categorías</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          </div>

          <div className="col-span-2 col-start-1 row-start-3 flex min-w-0 items-center gap-2 rounded border border-[#808080] px-3 py-2.5 text-xs text-[#5B5B5B] sm:col-span-3 sm:row-start-2 xl:col-span-1 xl:col-start-3 xl:row-start-1">
            <Search aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.5} />
            <span>Buscar Productos</span>
          </div>

          <div className="col-start-2 row-start-1 flex items-center justify-end gap-3 text-[#4A4A4A] sm:col-start-3 xl:col-start-4">
            <span role="img" aria-label="Carrito de compras">
              <ShoppingCart aria-hidden="true" className="size-6" strokeWidth={1.5} />
            </span>
            <span role="img" aria-label="Perfil de usuario" className="flex size-9 items-center justify-center rounded-full bg-[#E5E7EB]">
              <UserRound aria-hidden="true" className="size-6" strokeWidth={1.5} />
            </span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          </div>
        </div>

        <div className="flex flex-col gap-5 bg-[#111827] px-6 py-6 text-white sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:px-8">
          <div className="relative h-8 w-24 shrink-0">
            {footerLogo ? (
              <Image
                src={footerLogo}
                alt="Logo en el pie de página de la tienda"
                fill
                unoptimized
                className={`object-contain object-left ${footerIsLocalLogo ? "invert mix-blend-screen" : ""}`}
              />
            ) : (
              <span className="flex h-full items-center text-xs">Sin logo configurado</span>
            )}
          </div>
          <p className="text-xs leading-relaxed sm:text-right sm:text-sm">
            Pie de página · Contacto · Términos y condiciones
          </p>
        </div>
      </div>

      <p className="mt-4 text-xs text-[#667085] sm:text-sm">
        La vista previa se actualiza antes de guardar los cambios.
      </p>
    </section>
  );
}
