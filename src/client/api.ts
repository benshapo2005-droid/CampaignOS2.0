export type ApiErrorBody = {
  error?: string;
  code?: string;
  latestVersion?: number;
  issues?: unknown[];
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly latestVersion?: number;
  readonly issues?: unknown[];

  constructor(status: number, body: ApiErrorBody) {
    super(body.error ?? `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.code = body.code ?? "REQUEST_FAILED";
    this.latestVersion = body.latestVersion;
    this.issues = body.issues;
  }
}

export async function apiGet<T>(url: string): Promise<T> {
  return request<T>(url, { method: "GET" });
}

export async function apiPost<T>(body: Record<string, unknown>): Promise<T> {
  return request<T>("/api/simulation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await parseJson(response);
  if (!response.ok) throw new ApiError(response.status, body as ApiErrorBody);
  return body as T;
}

async function parseJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new ApiError(response.status || 500, {
      code: "INVALID_SERVER_RESPONSE",
      error: "Simulation OS received an invalid server response",
    });
  }
}
