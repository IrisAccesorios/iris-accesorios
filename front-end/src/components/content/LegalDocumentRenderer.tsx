import type { ReactNode } from "react";

import type { PublicLegalSection } from "@/types/content/public-content.types";

type LegalDocumentRendererProps = {
  title: string;
  sections: PublicLegalSection[];
  publishedAt?: string;
  footer?: ReactNode;
};

function formatPublishedDate(value?: string) {
  if (!value) {
    return null;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return new Intl.DateTimeFormat("es-SV", {
    dateStyle: "long",
  }).format(date);
}

export default function LegalDocumentRenderer({
  title,
  sections,
  publishedAt,
  footer,
}: LegalDocumentRendererProps) {
  const publishedDate = formatPublishedDate(publishedAt);

  const orderedSections = [...sections].sort(
    (a, b) => a.order - b.order,
  );

  return (
    <article className="mx-auto w-full max-w-[900px] px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-16">
      <header className="border-b border-brand-border pb-8">
        <h1 className="text-2xl font-medium tracking-tight text-brand-text-oscuro sm:text-3xl">
          {title}
        </h1>

        {publishedDate ? (
          <p className="mt-3 text-sm text-brand-text-muted">
            Publicado el {publishedDate}
          </p>
        ) : null}
      </header>

      <div className="mt-8 space-y-9">
        {orderedSections.map((section) => {
          const sectionId = `legal-section-${section.order}`;

          return (
            <section
              key={`${section.order}-${section.heading}`}
              aria-labelledby={sectionId}
            >
              <h2
                id={sectionId}
                className="text-lg font-medium text-brand-text-oscuro"
              >
                {section.heading}
              </h2>

              <div className="mt-3 space-y-4">
                {section.blocks.map((block, blockIndex) => {
                  const blockKey = `${section.order}-${blockIndex}`;

                  if (
                    block.type === "PARAGRAPH" &&
                    block.text?.trim()
                  ) {
                    return (
                      <p
                        key={blockKey}
                        className="text-sm leading-7 text-brand-text-muted"
                      >
                        {block.text}
                      </p>
                    );
                  }

                  if (
                    block.type === "BULLET_LIST" &&
                    block.items?.length
                  ) {
                    return (
                      <ul
                        key={blockKey}
                        className="list-disc space-y-2 pl-5 text-sm leading-6 text-brand-text-muted"
                      >
                        {block.items.map((item, itemIndex) => (
                          <li key={`${blockKey}-${itemIndex}`}>
                            {item}
                          </li>
                        ))}
                      </ul>
                    );
                  }

                  if (
                    block.type === "NUMBERED_LIST" &&
                    block.items?.length
                  ) {
                    return (
                      <ol
                        key={blockKey}
                        className="list-decimal space-y-2 pl-5 text-sm leading-6 text-brand-text-muted"
                      >
                        {block.items.map((item, itemIndex) => (
                          <li key={`${blockKey}-${itemIndex}`}>
                            {item}
                          </li>
                        ))}
                      </ol>
                    );
                  }

                  return null;
                })}
              </div>
            </section>
          );
        })}
      </div>

      {footer ? (
        <footer className="mt-12 border-t border-brand-border pt-8">
          {footer}
        </footer>
      ) : null}
    </article>
  );
}
