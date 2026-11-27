"use client";

import { Mail, MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import Logo from "@/components/brand/Logo";
import { getPublicFooter } from "@/services/content/public-content.service";
import type { PublicFooterContent } from "@/types/content/public-content.types";

type FooterLink = {
  label: string;
  href?: string | null;
  external?: boolean;
};

type SocialLink = {
  label: string;
  href?: string | null;
  path: string;
};

const supportLinks: FooterLink[] = [
  {
    label: "Preguntas frecuentes",
    href: null,
  },
  {
    label: "Términos y condiciones",
    href: "/terminos-condiciones",
  },
  {
    label: "Política de privacidad",
    href: "/politicas-privacidad",
  },
];

const companyLinks: FooterLink[] = [
  {
    label: "Sobre nosotros",
    href: "/sobre-nosotros",
  },
];

const socialPaths = {
  facebook:
    "M13.5 21v-8h2.8l.4-3h-3.2V8.1c0-.9.3-1.6 1.6-1.6h1.8V3.8c-.8-.1-1.8-.2-2.7-.2-2.7 0-4.5 1.6-4.5 4.6V10H7v3h2.7v8h3.8Z",
  instagram:
    "M7.5 3h9A4.5 4.5 0 0 1 21 7.5v9a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 16.5v-9A4.5 4.5 0 0 1 7.5 3Zm0 2A2.5 2.5 0 0 0 5 7.5v9A2.5 2.5 0 0 0 7.5 19h9a2.5 2.5 0 0 0 2.5-2.5v-9A2.5 2.5 0 0 0 16.5 5h-9ZM12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm4.8-3.4a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z",
  tiktok:
    "M14.5 3c.2 1.7 1.2 3.1 2.7 3.9.8.4 1.6.6 2.3.6v3.1a9.1 9.1 0 0 1-4.9-1.5v6.3a6.2 6.2 0 1 1-5.3-6.1v3.2a3.1 3.1 0 1 0 2.2 2.9V3h4.7Z",
  x:
    "M4.5 4h3.7l4.5 6 5-6h1.8l-5.9 7.4L20 20h-3.7l-4.9-6.5L6 20H4.2l6.3-7.9L4.5 4Zm2.8 1.5 10 13h1.1l-10-13H7.3Z",
};

function hasHref(item: FooterLink | SocialLink) {
  return Boolean(item.href?.trim());
}

function FooterNavColumn({
  title,
  links,
}: {
  title: string;
  links: FooterLink[];
}) {
  const visibleLinks = links.filter(hasHref);

  if (visibleLinks.length === 0) {
    return null;
  }

  return (
    <nav aria-label={title}>
      <h2 className="text-xs font-medium uppercase tracking-wide text-brand-info-footer-text">
        {title}
      </h2>

      <ul className="mt-4 space-y-2.5">
        {visibleLinks.map((link) => {
          if (link.external) {
            return (
              <li key={link.label}>
                <a
                  href={link.href ?? ""}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-brand-info-footer-muted transition hover:text-brand-info-footer-text"
                >
                  {link.label}
                </a>
              </li>
            );
          }

          return (
            <li key={link.label}>
              <Link
                href={link.href ?? ""}
                className="text-sm text-brand-info-footer-muted transition hover:text-brand-info-footer-text"
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export default function Footer() {
  const [footerContent, setFooterContent] =
    useState<PublicFooterContent | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadFooter() {
      try {
        const content = await getPublicFooter(controller.signal);

        setFooterContent(content);
      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name === "AbortError"
        ) {
          return;
        }

        setFooterContent(null);
      }
    }

    void loadFooter();

    return () => controller.abort();
  }, []);

  const socialLinks: SocialLink[] = [
    {
      label: "Facebook",
      href: footerContent?.facebookUrl,
      path: socialPaths.facebook,
    },
    {
      label: "Instagram",
      href: footerContent?.instagramUrl,
      path: socialPaths.instagram,
    },
    {
      label: "TikTok",
      href: footerContent?.tiktokUrl,
      path: socialPaths.tiktok,
    },
    {
      label: "X",
      href: footerContent?.xUrl,
      path: socialPaths.x,
    },
  ];

  const visibleSocialLinks = socialLinks.filter(hasHref);
  const storedPhone = footerContent?.phone?.trim();
  const localDigits = storedPhone?.replace(/^\+503/, "").replace(/[\s.-]/g, "");
  const footerPhone = localDigits && /^\d{8}$/.test(localDigits)
    ? `+503 ${localDigits.slice(0, 4)}-${localDigits.slice(4)}`
    : storedPhone;

  const contactItems = [
    footerContent?.address
      ? {
          label: "Dirección",
          value: footerContent.address,
          href: null,
          Icon: MapPin,
        }
      : null,
    footerContent?.email
      ? {
          label: "Correo",
          value: footerContent.email,
          href: `mailto:${footerContent.email}`,
          Icon: Mail,
        }
      : null,
    footerPhone
      ? {
          label: "Teléfono",
          value: footerPhone,
          href: `tel:${footerPhone.replace(/[^+\d]/g, "")}`,
          Icon: Phone,
        }
      : null,
  ].filter(
    (
      item,
    ): item is {
      label: string;
      value: string;
      href: string | null;
      Icon: typeof MapPin;
    } => item !== null,
  );

  return (
    <footer className="mt-auto bg-brand-info-footer text-brand-info-footer-text">
      <div className="mx-auto grid max-w-[1280px] gap-10 px-6 py-12 sm:px-10 md:grid-cols-2 lg:grid-cols-[1.4fr_.8fr_.8fr_1.4fr]">
        <div>
          <Logo placement="store_footer" size="lg" />

          {footerContent?.description ? (
            <p className="mt-4 max-w-xs text-sm leading-6 text-brand-info-footer-muted">
              {footerContent.description}
            </p>
          ) : null}

          {visibleSocialLinks.length > 0 ? (
            <div
              className="mt-5 flex flex-wrap gap-3"
              aria-label="Redes sociales"
            >
              {visibleSocialLinks.map((social) => (
                <a
                  key={social.label}
                  href={social.href ?? ""}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={social.label}
                  title={social.label}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-surface text-brand-primary transition hover:scale-105 hover:opacity-80"
                >
                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    className="h-3.5 w-3.5 fill-current"
                  >
                    <path d={social.path} />
                  </svg>
                </a>
              ))}
            </div>
          ) : null}
        </div>

        <FooterNavColumn
          title="Soporte"
          links={supportLinks}
        />

        <FooterNavColumn
          title="Empresa"
          links={companyLinks}
        />

        {contactItems.length > 0 ? (
          <div>
            <h2 className="text-xs font-medium uppercase tracking-wide text-brand-info-footer-text">
              Contacto
            </h2>

            <ul className="mt-4 space-y-3 text-sm text-brand-info-footer-muted">
              {contactItems.map(({ label, value, href, Icon }) => {
                const content = (
                  <>
                    <Icon
                      className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary"
                      aria-hidden="true"
                    />
                    <span>{value}</span>
                  </>
                );

                return (
                  <li
                    key={label}
                    className="flex gap-3 leading-5"
                  >
                    {href ? (
                      <a
                        href={href}
                        className="flex gap-3 transition hover:text-brand-info-footer-text"
                      >
                        {content}
                      </a>
                    ) : (
                      content
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="mx-auto max-w-[1280px] border-t border-brand-info-footer-border px-6 py-4 text-center text-xs text-brand-info-footer-muted">
        © 2026 Iris Accesorios. Todos los derechos reservados.
      </div>
    </footer>
  );
}
