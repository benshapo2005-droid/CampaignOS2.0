import { applicationErrorResponse } from "./http.ts";

export const API_VERSION = "1";

export function v1SuccessResponse(requestId: string, data: unknown, status = 200) {
  return Response.json({ apiVersion: API_VERSION, requestId, data }, { status });
}

export async function v1ErrorResponse(requestId: string, error: unknown) {
  const legacy = applicationErrorResponse(error);
  const body = await legacy.json() as {
    code: string;
    error: string;
    issues?: unknown;
    latestVersion?: number;
  };
  return Response.json({
    apiVersion: API_VERSION,
    requestId,
    error: {
      code: body.code,
      message: body.error,
      ...(body.issues === undefined ? {} : { issues: body.issues }),
      ...(body.latestVersion === undefined ? {} : { latestVersion: body.latestVersion }),
    },
  }, { status: legacy.status });
}
