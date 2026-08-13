import type { StoredFileMetadata } from "../adapters/persistence-types.ts";
import { ApiError } from "./api.ts";

export async function listCampaignFiles(campaignId: string) {
  return requestJson<{ files: StoredFileMetadata[] }>(
    `/api/files?campaignId=${encodeURIComponent(campaignId)}`,
  );
}

export async function uploadCampaignFile(campaignId: string, file: File) {
  const form = new FormData();
  form.set("campaignId", campaignId);
  form.set("file", file);
  return requestJson<{ file: StoredFileMetadata }>("/api/files", { method: "POST", body: form });
}

export function campaignFileDownloadUrl(campaignId: string, fileId: string) {
  return `/api/files?campaignId=${encodeURIComponent(campaignId)}&fileId=${encodeURIComponent(fileId)}`;
}

export async function deleteCampaignFile(campaignId: string, fileId: string) {
  const response = await fetch("/api/files", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ campaignId, fileId }),
  });
  if (!response.ok) throw await responseError(response);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw await responseError(response);
  return response.json() as Promise<T>;
}

async function responseError(response: Response) {
  let body: { code?: string; error?: string } = {};
  try { body = await response.json() as typeof body; } catch { /* use fallback */ }
  return new ApiError(response.status, {
    code: body.code ?? "FILE_REQUEST_FAILED",
    error: body.error ?? `File request failed (${response.status})`,
  });
}
