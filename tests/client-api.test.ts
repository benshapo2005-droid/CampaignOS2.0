import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, apiGet, apiPost } from "../src/client/api.ts";

test("api helpers preserve stable server error metadata", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json(
    { error: "Campaign changed", code: "STATE_CONFLICT", latestVersion: 7 },
    { status: 409 },
  );

  try {
    await assert.rejects(
      () => apiPost({ operation: "commit" }),
      (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 409);
        assert.equal(error.code, "STATE_CONFLICT");
        assert.equal(error.latestVersion, 7);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("api helpers return typed JSON responses", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_input, init) => Response.json({ method: init?.method ?? "GET" });

  try {
    assert.deepEqual(await apiGet<{ method: string }>("/api/simulation"), { method: "GET" });
    assert.deepEqual(await apiPost<{ method: string }>({ operation: "create" }), { method: "POST" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
