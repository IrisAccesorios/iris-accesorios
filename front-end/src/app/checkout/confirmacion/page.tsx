"use client";

import { Check, Copy, FileText } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

function ConfirmationContent() {
  const searchParams = useSearchParams();
  const orderNumber = searchParams.get("orderNumber") ?? "";
  const customerType = searchParams.get("customerType") ?? "GUEST";
  const isAuthenticated = customerType !== "GUEST";
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isAuthenticated) return;
    sessionStorage.removeItem("guestOrderAccessToken");
  }, [isAuthenticated]);

  const copyOrderNumber = async () => {
    if (!orderNumber) return;

    try {
      await navigator.clipboard.writeText(orderNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="bg-brand-surface px-5 py-12 sm:py-16 lg:py-20">
      <div className="mx-auto flex w-full max-w-[760px] flex-col items-center text-center">
        <div className="flex h-36 w-36 items-center justify-center rounded-full border-[10px] border-green-500 sm:h-40 sm:w-40">
          <Check className="h-20 w-20 text-green-500 sm:h-24 sm:w-24" strokeWidth={2.1} aria-hidden="true" />
        </div>

        <h1 className="font-fredoka mt-7 text-3xl font-bold leading-tight text-brand-text sm:text-4xl">
          ¡Tu compra ha sido <span className="text-brand-primary">realizada!</span>
        </h1>

        <p className="mt-3 max-w-[640px] text-sm leading-6 text-brand-text-muted sm:text-base">
          Gracias por confiar en Iris Accesorios. Hemos recibido tu pedido y pronto recibirás un correo con todos los detalles.
        </p>

        <section aria-label="Resumen de confirmación" className="mt-8 grid w-full overflow-hidden rounded-lg bg-brand-surface-muted text-left sm:grid-cols-2">
          <div className="flex items-center gap-4 px-6 py-6 sm:border-r sm:border-stone-300 sm:px-8">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-stone-200 text-stone-700">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-brand-text">Número de orden</p>
              <div className="mt-1 flex items-center gap-2">
                <strong className="truncate text-xl text-brand-text sm:text-2xl">#{orderNumber || "—"}</strong>
                {orderNumber ? (
                  <button type="button" onClick={copyOrderNumber} className="rounded p-1 text-brand-text-muted transition hover:bg-stone-200 hover:text-brand-text" aria-label="Copiar número de orden" title="Copiar número de orden">
                    {copied ? <Check className="h-5 w-5 text-green-600" aria-hidden="true" /> : <Copy className="h-5 w-5" aria-hidden="true" />}
                  </button>
                ) : null}
              </div>
              {copied ? <p role="status" className="mt-1 text-xs font-medium text-green-700">Número copiado</p> : null}
            </div>
          </div>

          <div className="border-t border-stone-300 px-6 py-6 sm:border-t-0 sm:px-8">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-green-200 bg-green-50 px-3 py-1 text-xs font-medium text-green-700">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Tu compra está en proceso
            </span>
            <p className="mt-3 text-xs leading-5 text-brand-text-muted">
              Te enviaremos actualizaciones por correo electrónico.
            </p>
          </div>
        </section>

        <div className="mt-7 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
          {isAuthenticated ? (
            <Link href="/cuenta/pedidos" className="inline-flex h-11 items-center justify-center rounded-md bg-brand-primary px-7 text-sm font-semibold text-brand-text-claro transition hover:bg-brand-primary-hover">
              Ver mi pedido
            </Link>
          ) : null}
          <Link href="/productos" className="inline-flex h-11 items-center justify-center rounded-md border border-brand-primary bg-white px-7 text-sm font-semibold text-brand-primary transition hover:bg-brand-primary-soft">
            Volver a la tienda
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function ConfirmationPage() {
  return (
    <Suspense fallback={<main className="flex min-h-[480px] items-center justify-center bg-brand-surface text-brand-text-muted">Cargando confirmación...</main>}>
      <ConfirmationContent />
    </Suspense>
  );
}
