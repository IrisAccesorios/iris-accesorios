import Image from "next/image";
import {
  RefreshCcw,
  ShoppingBag,
  Smile,
  Truck,
  type LucideIcon,
} from "lucide-react";

type BrandPillar = {
  title: string;
  description: string;
  Icon: LucideIcon;
};

const brandPillars: BrandPillar[] = [
  {
    title: "Envío rápido y cómodo",
    description:
      "Llevamos tus piezas favoritas hasta la puerta de tu casa en todo el país.",
    Icon: Truck,
  },
  {
    title: "Compra de manera fácil",
    description:
      "Atención personalizada para ayudarte a elegir el accesorio o regalo ideal.",
    Icon: ShoppingBag,
  },
  {
    title: "Satisfacción garantizada",
    description:
      "Diseños seleccionados para brindarte estilo, confianza y asesoría de cuidado en cada compra.",
    Icon: Smile,
  },
  {
    title: "Acero inoxidable y durabilidad",
    description:
      "Joyas de alta calidad, resistentes al agua y diseñadas para mantener su brillo en el uso diario.",
    Icon: RefreshCcw,
  },
];

export default function WhyChooseUs() {
  return (
    <section
      aria-labelledby="why-choose-us-title"
      className="relative overflow-hidden bg-gradient-to-br from-white via-white to-brand-info-footer/10"
    >
      <div
        aria-hidden="true"
        className="absolute -left-20 top-12 h-48 w-48 rounded-full bg-brand-info-footer/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="absolute -right-16 bottom-0 h-56 w-56 rounded-full bg-brand-primary/10 blur-3xl"
      />

      <div className="relative mx-auto grid w-full max-w-[1280px] gap-10 px-4 py-14 sm:px-6 lg:h-[calc(100svh-10rem)] lg:min-h-[650px] lg:grid-cols-[1.08fr_0.92fr] lg:items-center lg:gap-12 lg:px-8 lg:py-7">
        <div>
          <span className="inline-flex rounded-full bg-brand-info-footer/20 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-brand-primary">
            La esencia de IRIS
          </span>

          <h2
            id="why-choose-us-title"
            className="store-section-title mt-4 text-brand-text-oscuro"
          >
            ¿Por qué elegirnos?
          </h2>

          <p className="mt-3 text-base font-medium leading-7 text-brand-text-oscuro sm:text-lg">
            ¡La joyería perfecta para resaltar tu estilo único!
          </p>
          <p className="mt-1 text-sm leading-6 text-brand-text-muted sm:text-base">
            Elegancia, brillo y durabilidad en cada pieza.
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {brandPillars.map(({ title, description, Icon }) => (
              <article
                key={title}
                className="group rounded-2xl border border-brand-border/70 bg-white/80 p-4 shadow-[0_10px_35px_rgba(15,23,42,0.04)] backdrop-blur-sm transition duration-300 hover:-translate-y-1 hover:border-brand-info-footer hover:shadow-[0_16px_40px_rgba(184,10,24,0.09)]"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-info-footer/20 text-brand-text-oscuro transition-colors group-hover:bg-brand-info-footer group-hover:text-white">
                  <Icon
                    aria-hidden="true"
                    className="h-5 w-5"
                    strokeWidth={1.8}
                  />
                </span>

                <h3 className="mt-3 text-sm font-semibold leading-5 text-brand-text-oscuro sm:text-base">
                  {title}
                </h3>
                <p className="mt-2 text-xs leading-5 text-brand-text-muted sm:text-[13px]">
                  {description}
                </p>
              </article>
            ))}
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[520px] lg:mx-0 lg:ml-auto">
          <div
            aria-hidden="true"
            className="absolute -inset-3 rotate-2 rounded-[2rem] bg-brand-info-footer/25"
          />
          <div className="relative aspect-[0.94] overflow-hidden rounded-[1.75rem] border-4 border-white bg-brand-surface-muted shadow-[0_24px_70px_rgba(15,23,42,0.14)] sm:aspect-[0.9] lg:h-[min(590px,calc(100svh-13.5rem))] lg:min-h-[520px] lg:aspect-auto">
            <Image
              src="/images/home/iris-home.png"
              alt="Mujer luciendo collar, aretes y pulsera dorados de IRIS Accesorios"
              fill
              sizes="(max-width: 1024px) 100vw, 520px"
              className="object-cover object-top"
            />
          </div>
          <div className="absolute -bottom-5 -left-5 rounded-2xl border border-white/80 bg-white/90 px-5 py-4 shadow-lg backdrop-blur-md sm:-left-8">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-primary">
              Brilla a tu manera
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
