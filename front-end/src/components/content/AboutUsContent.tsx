import Image from "next/image";

import { shouldDisableCmsImageOptimization } from "@/lib/cms-image";

type AboutUsBlock = {
  title: string;
  text: string;
  imageSrc: string;
  imageAlt: string;
};

type AboutUsContentProps = {
  history: AboutUsBlock;
  mission: AboutUsBlock;
  vision: AboutUsBlock;
};

export default function AboutUsContent({
  history,
  mission,
  vision,
}: AboutUsContentProps) {
  const blocks = [history, mission, vision];

  return (
    <article className="mx-auto w-full max-w-[1200px] px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-20">
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-16 xl:gap-20">
        <div className="grid h-[460px] grid-cols-2 grid-rows-2 gap-3 sm:h-[560px] sm:gap-4 lg:h-[520px]">
          <div className="relative col-start-1 row-start-1 overflow-hidden rounded-md bg-brand-surface-muted">
            <Image
              src={history.imageSrc}
              alt={history.imageAlt}
              fill
              sizes="(max-width: 1024px) 50vw, 260px"
              unoptimized={shouldDisableCmsImageOptimization(
                history.imageSrc,
              )}
              className="object-cover"
            />
          </div>

          <div className="relative col-start-1 row-start-2 overflow-hidden rounded-md bg-brand-surface-muted">
            <Image
              src={vision.imageSrc}
              alt={vision.imageAlt}
              fill
              sizes="(max-width: 1024px) 50vw, 260px"
              unoptimized={shouldDisableCmsImageOptimization(
                vision.imageSrc,
              )}
              className="object-cover"
            />
          </div>

          <div className="relative col-start-2 row-span-2 row-start-1 my-auto h-[68%] overflow-hidden rounded-md bg-brand-surface-muted">
            <Image
              src={mission.imageSrc}
              alt={mission.imageAlt}
              fill
              sizes="(max-width: 1024px) 50vw, 260px"
              unoptimized={shouldDisableCmsImageOptimization(
                mission.imageSrc,
              )}
              className="object-cover"
            />
          </div>
        </div>

        <div className="w-full">
          <header>
            <p className="text-xs font-medium uppercase tracking-[0.42em] text-brand-danger">
              Un poco de
            </p>

            <h1 className="mt-3 text-3xl font-medium uppercase tracking-[0.12em] text-brand-text-oscuro sm:text-4xl">
              Sobre nosotros
            </h1>
          </header>

          <div className="mt-8 space-y-7">
            {blocks.map((block) => (
              <section key={block.title}>
                <h2 className="text-sm font-semibold text-brand-primary">
                  {block.title}
                </h2>

                <p className="mt-1 text-sm leading-6 text-brand-text-muted">
                  {block.text}
                </p>
              </section>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}
