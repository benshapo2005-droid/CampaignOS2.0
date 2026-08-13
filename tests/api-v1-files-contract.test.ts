import assert from "node:assert/strict";
import test from "node:test";

import { createV1FileRouteHandlers } from "../app/api/v1/files/route.ts";
import type { AuthenticatedActor } from "../src/adapters/authentication.ts";
import {
  FileStorageUnavailableError,
  FileValidationError,
  StoredFileNotFoundError,
} from "../src/application/file-service.ts";

const actor: AuthenticatedActor = {
  id: "owner@example.com",
  email: "owner@example.com",
  displayName: "Owner",
  source: "cloudflare_access",
  platformAccountId: "access-owner",
  identityEvidence: [
    { kind: "verified_email", value: "owner@example.com", source: "cloudflare_access" },
  ],
};

function fixture() {
  const metadata = {
    id: "file-1",
    campaignId: "cmp-1",
    filename: "briefing.txt",
    contentType: "text/plain",
    sizeBytes: 8,
    checksumSha256: "a".repeat(64),
    version: 1,
    status: "available" as const,
    createdAt: "2030-01-01T00:00:00.000Z",
    updatedAt: "2030-01-01T00:00:00.000Z",
  };
  return {
    async list() { return [metadata]; },
    async upload(_actor: AuthenticatedActor, input: { filename: string }) {
      return { ...metadata, filename: input.filename };
    },
    async download() {
      return { metadata, bytes: new TextEncoder().encode("briefing").buffer };
    },
    async delete() {},
  };
}

test("v1 files list and upload use the stable response envelope", async () => {
  const handlers = createV1FileRouteHandlers(fixture(), async () => actor, () => "req-files");
  const listResponse = await handlers.GET(new Request("https://simulation.test/api/v1/files?campaignId=cmp-1"));
  const listBody = await listResponse.json() as { apiVersion: string; requestId: string; data: { files: unknown[] } };

  assert.equal(listBody.apiVersion, "1");
  assert.equal(listBody.requestId, "req-files");
  assert.equal(listBody.data.files.length, 1);

  const form = new FormData();
  form.set("campaignId", "cmp-1");
  form.set("file", new File(["briefing"], "uploaded.txt", { type: "text/plain" }));
  const uploadResponse = await handlers.POST(new Request("https://simulation.test/api/v1/files", {
    method: "POST",
    body: form,
  }));
  const uploadBody = await uploadResponse.json() as { data: { file: { filename: string } } };

  assert.equal(uploadResponse.status, 201);
  assert.equal(uploadBody.data.file.filename, "uploaded.txt");
});

test("v1 file bytes carry API and request identity headers", async () => {
  const handlers = createV1FileRouteHandlers(fixture(), async () => actor, () => "req-download");
  const response = await handlers.GET(new Request(
    "https://simulation.test/api/v1/files?campaignId=cmp-1&fileId=file-1",
  ));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-simulation-api-version"), "1");
  assert.equal(response.headers.get("x-request-id"), "req-download");
  assert.equal(await response.text(), "briefing");
});

test("v1 file delete returns an explicit success envelope", async () => {
  const handlers = createV1FileRouteHandlers(fixture(), async () => actor, () => "req-delete");
  const response = await handlers.DELETE(new Request("https://simulation.test/api/v1/files", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ campaignId: "cmp-1", fileId: "file-1" }),
  }));

  assert.deepEqual(await response.json(), {
    apiVersion: "1",
    requestId: "req-delete",
    data: { deleted: true },
  });
});

test("v1 files preserve typed permanent and retryable failures", async () => {
  const cases = [
    { error: new FileValidationError("File is empty"), status: 422, code: "FILE_VALIDATION_FAILED" },
    { error: new StoredFileNotFoundError("Stored file not found"), status: 404, code: "FILE_NOT_FOUND" },
    { error: new FileStorageUnavailableError("Stored file bytes are unavailable"), status: 503, code: "FILE_STORAGE_UNAVAILABLE" },
  ];

  for (const item of cases) {
    const service = { ...fixture(), async download() { throw item.error; } };
    const handlers = createV1FileRouteHandlers(service, async () => actor, () => "req-file-error");
    const response = await handlers.GET(new Request(
      "https://simulation.test/api/v1/files?campaignId=cmp-1&fileId=file-1",
    ));
    const body = await response.json() as { error: { code: string } };
    assert.equal(response.status, item.status);
    assert.equal(body.error.code, item.code);
  }
});
