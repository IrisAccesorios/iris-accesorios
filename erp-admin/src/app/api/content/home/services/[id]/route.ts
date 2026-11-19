import { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

const BACKEND_PATH = "/admin/content/home/services";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(
  request: NextRequest,
  context: RouteContext,
) {
  const { id } = await context.params;
  const formData = await request.formData();

  const response = await fetchBackendWithAuth(
    getBackendUrl(`${BACKEND_PATH}/${encodeURIComponent(id)}`),
    {
      method: "PATCH",
      body: formData,
    },
    { contentType: null },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}

export async function DELETE(
  _request: NextRequest,
  context: RouteContext,
) {
  const { id } = await context.params;

  const response = await fetchBackendWithAuth(
    getBackendUrl(`${BACKEND_PATH}/${encodeURIComponent(id)}`),
    {
      method: "DELETE",
    },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}