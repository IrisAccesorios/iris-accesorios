import { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

const BACKEND_PATH = "/admin/content/home/services/reorder";

export async function PATCH(request: NextRequest) {
  const body = await request.json();

  const response = await fetchBackendWithAuth(
    getBackendUrl(BACKEND_PATH),
    {
      method: "PATCH",
      body: JSON.stringify(body),
    },
    {
      contentType: "application/json",
    },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}
