import {
  fetchBackendWithAuth,
  forwardBackendResponse,
  getBackendUrl,
  unauthorizedResponse,
} from "@/lib/backend-proxy";
import type { NextRequest } from "next/server";

const BACKEND_PATH = "/pos/services";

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

export async function POST(request: NextRequest): Promise<Response> {
  const response = await fetchBackendWithAuth(
    getBackendUrl(BACKEND_PATH),
    { method: "POST", body: await request.text() },
  );

  if (response.status === 401) {
    return unauthorizedResponse();
  }

  return forwardBackendResponse(response);
}
