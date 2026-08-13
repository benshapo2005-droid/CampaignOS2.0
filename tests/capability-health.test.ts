import assert from "node:assert/strict";
import test from "node:test";

import type { AuthenticatedActor } from "../src/adapters/authentication.ts";
import { R2FileStorageAdapter } from "../src/adapters/file-storage.ts";
import { buildCapabilityReport } from "../src/application/capabilities.ts";

test("R2 health is read-only and never writes a sentinel object", async () => {
  const bucket = new RecordingBucket();
  const health = await new R2FileStorageAdapter(bucket).checkHealth();
  assert.deepEqual(health, { ok: true });
  assert.deepEqual(bucket.calls, ["head:health/read-only-probe"]);
});

test("capability report discloses the verified-email portability limitation", () => {
  const actor: AuthenticatedActor = {
    id: "owner@example.com", email: "owner@example.com", displayName: "Owner",
    source: "sites_header", platformAccountId: null,
    identityEvidence: [{ kind: "verified_email", value: "owner@example.com", source: "sites_header" }],
  };
  const report = buildCapabilityReport(actor, { ok: true }, { ok: true }, "2030-01-01T00:00:00.000Z");
  assert.equal(report.authentication.level, "degraded");
  assert.match(String(report.authentication.limitation), /email change/i);
  assert.equal(report.persistence.level, "active");
  assert.equal(report.fileStorage.level, "active");
});

class RecordingBucket {
  readonly calls: string[] = [];
  async head(key: string) { this.calls.push(`head:${key}`); return null; }
  async put() { this.calls.push("put"); }
  async get() { return null; }
  async delete() { this.calls.push("delete"); }
}
