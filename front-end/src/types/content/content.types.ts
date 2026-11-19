/** Local presentation models until the backend defines published-content responses. */
export type AboutUsSectionId = "history" | "mission" | "vision";

export interface AboutUsSectionContent {
  id: AboutUsSectionId;
  text: string;
  imageUrl: string | null;
}

export interface AboutUsContent {
  sections: AboutUsSectionContent[];
}

/** Mirrors the ERP editor's data-only LegalBlock/LegalDocument structure. */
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
