import type { SectionId } from "./about-us-api";

export interface PublicationBlock {
  id: SectionId;
  text: string;
  hasImage: boolean;
  dirty: boolean;
}

export class PublicationFlowError extends Error {
  readonly stage: "validation" | "save" | "publish";
  readonly savedCount: number;
  readonly failedBlock?: SectionId;

  constructor(
    stage: "validation" | "save" | "publish",
    savedCount: number,
    cause?: unknown,
    failedBlock?: SectionId,
  ) {
    super(cause instanceof Error ? cause.message : "No se pudo completar la publicación.");
    this.stage = stage;
    this.savedCount = savedCount;
    this.failedBlock = failedBlock;
  }
}

export async function runAboutUsPublication(
  blocks: PublicationBlock[],
  save: (id: SectionId) => Promise<boolean>,
  publish: () => Promise<unknown>,
): Promise<number> {
  const expected = ["history", "mission", "vision"];
  if (
    blocks.length !== 3 ||
    !expected.every((id) => blocks.some((block) => block.id === id)) ||
    blocks.some((block) => !block.text.trim() || !block.hasImage)
  ) {
    throw new PublicationFlowError("validation", 0);
  }

  let savedCount = 0;
  for (const block of blocks) {
    if (!block.dirty) continue;
    try {
      if (!(await save(block.id))) throw new Error(`No se pudo guardar ${block.id}.`);
      savedCount++;
    } catch (error) {
      throw new PublicationFlowError("save", savedCount, error, block.id);
    }
  }

  try {
    await publish();
  } catch (error) {
    throw new PublicationFlowError("publish", savedCount, error);
  }
  return savedCount;
}

/** Synchronous gate covers double clicks before React has rerendered. */
export { createPublicationGate } from "../utils/createPublicationGate.ts";
