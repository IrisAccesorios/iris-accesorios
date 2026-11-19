"use client";

import { useEffect, useState } from "react";

import AboutUsContent from "@/components/content/AboutUsContent";
import PublicContentState from "@/components/content/PublicContentState";
import { getPublicAboutUs } from "@/services/content/public-content.service";
import type { PublicAboutUsContent } from "@/types/content/public-content.types";

type AboutUsViewContent = {
  history: {
    title: string;
    text: string;
    imageSrc: string;
    imageAlt: string;
  };
  mission: {
    title: string;
    text: string;
    imageSrc: string;
    imageAlt: string;
  };
  vision: {
    title: string;
    text: string;
    imageSrc: string;
    imageAlt: string;
  };
};

type ContentStatus = "loading" | "ready" | "empty" | "error";

function isFileNameAlt(alt: string): boolean {
  return /^[^\\/]+\.[a-z0-9]{2,8}$/i.test(alt.trim());
}

function getSemanticImageAlt(
  alt: string | undefined,
  fallback: string,
): string {
  const normalizedAlt = alt?.trim();

  if (normalizedAlt && !isFileNameAlt(normalizedAlt)) {
    return normalizedAlt;
  }

  return fallback;
}

function mapAboutUsContent(
  content: PublicAboutUsContent,
): AboutUsViewContent | null {
  const history = content.blocks.find(
    (block) => block.type === "HISTORY",
  );
  const mission = content.blocks.find(
    (block) => block.type === "MISSION",
  );
  const vision = content.blocks.find(
    (block) => block.type === "VISION",
  );

  if (
    !history?.text.trim() ||
    !history.image?.publicUrl ||
    !mission?.text.trim() ||
    !mission.image?.publicUrl ||
    !vision?.text.trim() ||
    !vision.image?.publicUrl
  ) {
    return null;
  }

  return {
    history: {
      title: "Nuestra historia",
      text: history.text,
      imageSrc: history.image.publicUrl,
      imageAlt: getSemanticImageAlt(
        history.image.alt,
        "Nuestra historia",
      ),
    },
    mission: {
      title: "Nuestra misión",
      text: mission.text,
      imageSrc: mission.image.publicUrl,
      imageAlt: getSemanticImageAlt(
        mission.image.alt,
        "Nuestra misión",
      ),
    },
    vision: {
      title: "Nuestra visión",
      text: vision.text,
      imageSrc: vision.image.publicUrl,
      imageAlt: getSemanticImageAlt(
        vision.image.alt,
        "Nuestra visión",
      ),
    },
  };
}

export default function AboutUsPage() {
  const [status, setStatus] =
    useState<ContentStatus>("loading");
  const [content, setContent] =
    useState<AboutUsViewContent | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadContent() {
      setStatus("loading");
      setContent(null);

      try {
        const publishedContent = await getPublicAboutUs(
          controller.signal,
        );

        if (!publishedContent) {
          setStatus("empty");
          return;
        }

        const mappedContent =
          mapAboutUsContent(publishedContent);

        if (!mappedContent) {
          setStatus("empty");
          return;
        }

        setContent(mappedContent);
        setStatus("ready");
      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name === "AbortError"
        ) {
          return;
        }

        setStatus("error");
      }
    }

    void loadContent();

    return () => controller.abort();
  }, [retryCount]);

  return (
    <PublicContentState
      status={status}
      emptyMessage="La sección Sobre nosotros aún no ha sido publicada."
      errorMessage="No fue posible cargar Sobre nosotros en este momento."
      onRetry={() =>
        setRetryCount((current) => current + 1)
      }
    >
      {content ? (
        <AboutUsContent
          history={content.history}
          mission={content.mission}
          vision={content.vision}
        />
      ) : null}
    </PublicContentState>
  );
}
