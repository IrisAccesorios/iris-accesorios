/** Data-only shape for the shared legal document editor. */
export type LegalBlock =
  | { type: "paragraph"; text: string }
  | { type: "bulletList" | "numberedList"; items: string[] };

export interface LegalSection {
  title: string;
  blocks: LegalBlock[];
}

export interface LegalDocument {
  title?: string;
  sections: LegalSection[];
}

export interface EditableBlock {
  id: string;
  content: LegalBlock;
}

export interface EditableSection {
  id: string;
  title: string;
  blocks: EditableBlock[];
}

export interface EditableLegalDocument {
  title: string;
  sections: EditableSection[];
}

export interface LegalDocumentErrors {
  title?: string;
  document?: string;
  sections: Record<string, { title?: string; blocks?: string; blockErrors: Record<string, string> }>;
}

export function createBlock(type: LegalBlock["type"] = "paragraph"): EditableBlock {
  return {
    id: crypto.randomUUID(),
    content: type === "paragraph" ? { type, text: "" } : { type, items: [""] },
  };
}

export function createSection(): EditableSection {
  return { id: crypto.randomUUID(), title: "", blocks: [createBlock()] };
}

export function moveSection(sections: EditableSection[], from: number, to: number): EditableSection[] {
  if (from < 0 || to < 0 || from >= sections.length || to >= sections.length) return sections;
  const reordered = [...sections];
  reordered.splice(to, 0, reordered.splice(from, 1)[0]);
  return reordered;
}

export function updateListItem(items: string[], index: number, value: string): string[] {
  return items.map((item, itemIndex) => itemIndex === index ? value : item);
}

export function removeListItem(items: string[], index: number): string[] {
  return items.filter((_, itemIndex) => itemIndex !== index);
}

export function validateLegalDocument(document: EditableLegalDocument): LegalDocumentErrors {
  const errors: LegalDocumentErrors = { sections: {} };
  if (document.sections.length === 0) errors.document = "Agrega al menos una sección.";

  for (const section of document.sections) {
    const sectionErrors: LegalDocumentErrors["sections"][string] = { blockErrors: {} };
    if (!section.title.trim()) sectionErrors.title = "Escribe el título de esta sección.";
    if (section.blocks.length === 0) sectionErrors.blocks = "Agrega al menos un bloque.";

    for (const block of section.blocks) {
      const content = block.content;
      if (content.type === "paragraph") {
        if (!content.text.trim()) sectionErrors.blockErrors[block.id] = "Escribe el texto de este párrafo.";
      } else if (content.items.length === 0 || content.items.some((item) => !item.trim())) {
        sectionErrors.blockErrors[block.id] = "Cada elemento de la lista debe tener texto.";
      }
    }

    if (sectionErrors.title || sectionErrors.blocks || Object.keys(sectionErrors.blockErrors).length) {
      errors.sections[section.id] = sectionErrors;
    }
  }
  return errors;
}

export function toLegalDocument(document: EditableLegalDocument): LegalDocument {
  return {
    ...(document.title.trim() ? { title: document.title.trim() } : {}),
    sections: document.sections.map((section) => ({
      title: section.title.trim(),
      blocks: section.blocks.map(({ content }) => content.type === "paragraph"
        ? { type: content.type, text: content.text.trim() }
        : { type: content.type, items: content.items.map((item) => item.trim()) }),
    })),
  };
}

/** Compare document content, excluding editor-only IDs and selection state. */
export function hasUnsavedChanges(
  document: EditableLegalDocument,
  initial: EditableLegalDocument,
): boolean {
  const snapshot = (draft: EditableLegalDocument) => JSON.stringify({
    title: draft.title,
    sections: draft.sections.map((section) => ({
      title: section.title,
      blocks: section.blocks.map((block) => block.content),
    })),
  });

  return snapshot(document) !== snapshot(initial);
}
