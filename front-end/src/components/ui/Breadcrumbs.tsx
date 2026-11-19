import Link from "next/link";
import { ChevronRight } from "lucide-react";

type BreadcrumbItem = {
  label: string;
  href?: string;
};

type BreadcrumbsProps = {
  items: readonly BreadcrumbItem[];
  className?: string;
};

export default function Breadcrumbs({ items, className = "" }: BreadcrumbsProps) {
  if (items.length === 0) return null;

  return (
    <nav
      aria-label="Ruta de navegación"
      className={`rounded-xl border border-brand-border bg-brand-surface-muted px-4 py-3 sm:px-5 ${className}`}
    >
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 text-xs font-medium text-brand-text-muted sm:gap-x-3 sm:text-sm">
        {items.map((item, index) => {
          const isCurrent = index === items.length - 1;

          return (
            <li key={`${item.href ?? "current"}-${item.label}`} className="inline-flex min-w-0 items-center gap-2 sm:gap-3">
              {index > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />}
              {!isCurrent && item.href ? (
                <Link href={item.href} className="inline-flex min-h-7 items-center rounded transition-colors hover:text-brand-text-oscuro">
                  {item.label}
                </Link>
              ) : (
                <span aria-current={isCurrent ? "page" : undefined} className={`inline-flex min-h-7 items-center ${isCurrent ? "font-semibold text-brand-primary" : ""}`}>
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
