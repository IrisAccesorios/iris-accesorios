import type { NextRequest } from "next/server";

import { forwardPurchasesRequest } from "@/features/compras/server/purchases-api";

export async function POST(request: NextRequest) {
  return forwardPurchasesRequest("/purchases/replenishment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: await request.text(),
  });
}
