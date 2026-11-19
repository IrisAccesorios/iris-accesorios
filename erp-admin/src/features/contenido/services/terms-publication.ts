import type { EditableLegalDocument } from "../model/legal-document.ts";
import {
  type TermsAdminDocument,
  type TermsContentPayload,
  toTermsPayload,
  validateTermsDocument,
} from "./terms-api.ts";

export class TermsPublicationError extends Error {
  readonly stage: "validation" | "save" | "publish";

  constructor(stage: "validation" | "save" | "publish", cause?: unknown) {
    super(cause instanceof Error ? cause.message : "No se pudo completar la publicación de Términos.");
    this.stage = stage;
  }
}

export async function runTermsPublication(
  document: EditableLegalDocument,
  save: (payload: TermsContentPayload) => Promise<TermsAdminDocument>,
  publish: () => Promise<string>,
  onSaved: (document: TermsAdminDocument) => void,
): Promise<string> {
  const errors = validateTermsDocument(document);
  if (errors.title || errors.document || Object.keys(errors.sections).length) {
    throw new TermsPublicationError("validation");
  }

  try {
    const saved = await save(toTermsPayload(document));
    onSaved(saved);
  } catch (error) {
    throw new TermsPublicationError("save", error);
  }

  try {
    return await publish();
  } catch (error) {
    throw new TermsPublicationError("publish", error);
  }
}

export { createPublicationGate as createTermsPublicationGate } from "../utils/createPublicationGate.ts";
