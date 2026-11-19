import { NextRequest } from "next/server";

import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";

const BACKEND_PATH = "/admin/content/home/services";

export async function GET() {
  const response = await fetchBackendWithAuth(
    getBackendUrl(BACKEND_PATH),
    { method: "GET" },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}

export async function POST(request: NextRequest) {
  const formData = await request.formData();

  const response = await fetchBackendWithAuth(
    getBackendUrl(BACKEND_PATH),
    {
      method: "POST",
      body: formData,
    },
    {
      contentType: null,
    },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}
