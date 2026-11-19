import Link from "next/link";
import type { ReactNode } from "react";

type ProductSectionProps = {
  title: string;
  viewAllHref?: string;
  viewAllLabel?: string;
  children: ReactNode;
};

export default function ProductSection({
  title,
  viewAllHref,
  viewAllLabel = "VER TODO",
  children,
}: ProductSectionProps) {
  return (
    <section className="mx-auto w-full max-w-[1120px] px-4 py-9 sm:px-6 lg:px-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h2 className="store-section-title text-brand-text-oscuro">
          {title}
        </h2>

        {viewAllHref ? (
          <Link
            href={viewAllHref}
            className="inline-flex h-8 shrink-0 items-center justify-center rounded bg-brand-primary px-3 text-[11px] font-semibold uppercase tracking-wide text-brand-text-claro transition hover:bg-brand-primary-hover"
          >
            {viewAllLabel}
          </Link>
        ) : null}
      </div>

      {children}
    </section>
  );
}
