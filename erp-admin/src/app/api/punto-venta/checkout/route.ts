import type { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

export async function POST(request: NextRequest): Promise<Response> {
  const body = await request.text();
  const idempotencyKey = request.headers.get("idempotency-key");
  const headers = new Headers();

  if (idempotencyKey) {
    headers.set("Idempotency-Key", idempotencyKey);
  }

  const response = await fetchBackendWithAuth(
    getBackendUrl("/pos/sales/checkout"),
    {
      method: "POST",
      body,
      headers,
      cache: "no-store",
    },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}
