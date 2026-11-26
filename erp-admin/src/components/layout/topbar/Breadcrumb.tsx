"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { canAccessRoute, isRouteOrChild, type RouteAccess } from "@/constants/route-permissions";
import { sidebarItems } from "../sidebar/sidebar-items";

type BreadcrumbItem = {
  href?: string;
  label: string;
};

const CONTENT_LABELS: Record<string, string> = {
  "/contenido": "Contenido",
  "/contenido/pagina-inicio": "Página de inicio",
  "/contenido/pagina-inicio/hero-banner": "Banner principal",
  "/contenido/pagina-inicio/logo": "Logo",
  "/contenido/pagina-inicio/servicios": "Servicios",
  "/contenido/pagina-inicio/footer": "Pie de página",
  "/contenido/sobre-nosotros": "Sobre nosotros",
  "/contenido/terminos-condiciones": "Términos y condiciones",
  "/contenido/politicas-privacidad": "Política de privacidad",
  "/contenido/sucursales": "Sucursales y retiro en tienda",
};

function getContentBreadcrumbs(pathname: string): BreadcrumbItem[] {
  const segments = pathname.split("/").filter(Boolean);
  const items: BreadcrumbItem[] = [
    { href: "/dashboard", label: "Admin" },
  ];

  let currentPath = "";

  segments.forEach((segment, index) => {
    currentPath += `/${segment}`;
    const isCurrentPage = index === segments.length - 1;

    items.push({
      href: isCurrentPage ? undefined : currentPath,
      label:
        CONTENT_LABELS[currentPath] ??
        getLabelFromSegment(segment),
    });
  });

  return items;
}

function getDefaultBreadcrumbs(pathname: string): BreadcrumbItem[] {
  const activeItem = sidebarItems.find(
    (item) => isRouteOrChild(pathname, item.href),
  );
  const currentLabel =
    activeItem?.label ?? getLabelFromPathname(pathname);

  return [
    { href: "/dashboard", label: "Admin" },
    ...(currentLabel && pathname !== "/dashboard"
      ? [{ label: currentLabel }]
      : []),
  ];
}

export default function Breadcrumb({ routeAccess }: { routeAccess: RouteAccess }) {
  const pathname = usePathname();
  const items = isRouteOrChild(pathname, "/contenido")
    ? getContentBreadcrumbs(pathname)
    : getDefaultBreadcrumbs(pathname);

  return (
    <nav aria-label="Migas de pan" className="min-w-0">
      <ol className="flex min-w-0 items-center text-sm">
        {items.map((item, index) => {
          const isCurrentPage = index === items.length - 1;

          return (
            <li
              key={`${item.label}-${index}`}
              className="flex min-w-0 items-center"
            >
              {index > 0 ? (
                <ChevronRight
                  aria-hidden="true"
                  size={16}
                  className="mx-2 shrink-0 text-gray-400"
                />
              ) : null}

              {item.href && !isCurrentPage && canAccessRoute(item.href, routeAccess) ? (
                <Link
                  href={item.href}
                  className="whitespace-nowrap text-gray-500 transition-colors hover:text-brand-primary"
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  aria-current={isCurrentPage ? "page" : undefined}
                  className={`truncate whitespace-nowrap ${
                    isCurrentPage
                      ? "font-medium text-black"
                      : "text-gray-500"
                  }`}
                >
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

function getLabelFromSegment(segment: string): string {
  return decodeURIComponent(segment)
    .replaceAll("-", " ")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) =>
      character.toUpperCase(),
    );
}

function getLabelFromPathname(pathname: string): string {
  const segment = pathname
    .split("/")
    .filter(Boolean)
    .at(-1);

  return segment ? getLabelFromSegment(segment) : "";
}
