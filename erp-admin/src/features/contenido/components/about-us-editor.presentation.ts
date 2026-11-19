import type { SectionId } from "../services/about-us-api";

export interface SectionImage {
  src: string;
  name: string;
  width: number | null;
  height: number | null;
  alt: string;
}

export interface AboutSection {
  id: SectionId;
  title: string;
  description: string;
  text: string;
  image: SectionImage | null;
  imageFile: File | null;
  imageError: string | null;
}

export function hasContent(text: string): boolean {
  return text.trim().length > 0;
}

export function isSectionComplete(section: AboutSection): boolean {
  return hasContent(section.text) && section.image !== null;
}

export function getCompletionMessage(
  sections: AboutSection[],
  action: "guardar" | "publicar" = "publicar",
): string {
  const missingImages = sections.filter((section) => section.image === null).length;
  const missingTexts = sections.filter((section) => !hasContent(section.text)).length;

  if (missingImages === 0 && missingTexts === 0) {
    return "El contenido obligatorio está completo.";
  }

  const missingRequirements: string[] = [];

  if (missingImages > 0) {
    missingRequirements.push(
      `${missingImages} ${missingImages === 1 ? "imagen" : "imágenes"}`,
    );
  }

  if (missingTexts > 0) {
    missingRequirements.push(
      `${missingTexts} ${missingTexts === 1 ? "texto" : "textos"}`,
    );
  }

  const missingFields = missingImages + missingTexts;
  return `${missingFields === 1 ? "Falta" : "Faltan"} ${missingRequirements.join(
    " y ",
  )} para poder ${action}.`;
}
