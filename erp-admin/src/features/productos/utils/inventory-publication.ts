export type InventoryPublicationState = {
  isPublished: boolean;
  canPublish: boolean;
  catalogProductId: string | null;
};

export function isInventoryPublicationBlocked(inventory: InventoryPublicationState): boolean {
  return inventory.isPublished || !inventory.canPublish;
}

export function getInventoryPublicationLabel(inventory: InventoryPublicationState): string | null {
  if (inventory.isPublished || inventory.catalogProductId) return "Ya publicado";
  if (!inventory.canPublish) return "No disponible para publicar";
  return null;
}

export function isInventoryAlreadyPublishedConflict(error: { status?: number; message?: string }): boolean {
  const message = error.message?.toLowerCase() ?? "";
  return error.status === 409 && (
    message.includes("inventory_already_published") ||
    message.includes("ya se encuentra asociado") ||
    message.includes("ya publicado")
  );
}
