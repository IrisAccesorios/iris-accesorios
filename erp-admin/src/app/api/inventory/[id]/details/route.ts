import { forwardInventoryRequest } from "@/features/inventario/server/inventory-api";

export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  return forwardInventoryRequest(`/inventory/${id}/details`, {
    method: "GET",
  });
}