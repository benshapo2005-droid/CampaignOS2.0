import assert from "node:assert/strict";
import test from "node:test";

import { createV1SimulationRouteHandlers } from "../src/application/simulation-http-handler.ts";
import type { AuthenticatedActor } from "../src/adapters/authentication.ts";
import { createCampaign, projectForPlayer } from "../src/kernel/index.ts";
import {
  getScenarioPack,
  scenarioPackDefaultVersions,
  scenarioPacks,
} from "../src/scenario/registry.ts";
import type { ScenarioPack, ScenarioPackDefaultVersions } from "../src/scenario/types.ts";

const actor: AuthenticatedActor = {
  id: "owner@example.com",
  email: "owner@example.com",
  displayName: "Owner",
  source: "sites_header",
  platformAccountId: null,
  identityEvidence: [{ kind: "verified_email", value: "owner@example.com", source: "sites_header" }],
};

function serviceFixture(
  packCatalog: ScenarioPack[] = scenarioPacks,
  defaultVersions: ScenarioPackDefaultVersions = scenarioPackDefaultVersions,
) {
  const pack = getScenarioPack("navy-jag-career", "0.1.0");
  const campaign = createCampaign({
    campaignId: "cmp-v1",
    pack,
    roleId: "junior-jag",
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
  return {
    async listCampaigns() { return { campaigns: [], packs: packCatalog, defaultVersions, actor, capabilities: {} }; },
    async openCampaign() { return projectForPlayer(campaign, pack); },
    async createCampaign() { return projectForPlayer(campaign, pack); },
    async importCampaign() { return projectForPlayer(campaign, pack); },
    async exportCampaign() { return JSON.stringify({ format: "simulation-os-owner-backup" }); },
    async exportPlayerCampaign() { return JSON.stringify({ format: "simulation-os-player-export" }); },
    async prepareAction() {
      return {
        campaignId: campaign.campaignId,
        stateVersion: campaign.stateVersion,
        action: {
          actionId: "reply_message",
          commitActionId: "send_message",
          label: "Reply",
          kind: "message" as const,
          requiredFields: ["subject", "body"],
          explicitConfirmation: true,
          aiAssistAllowed: true,
        },
      };
    },
    async commit() { throw new Error("not used"); },
    async advanceTime() { throw new Error("not used"); },
    async requestAI() { throw new Error("not used"); },
    async getDeveloperSnapshot() { throw new Error("not used"); },
  };
}

test("v1 GET returns a versioned success envelope with a request id", async () => {
  const handlers = createV1SimulationRouteHandlers(serviceFixture(), async () => actor, () => "req-1");
  const response = await handlers.GET(new Request("https://simulation.test/api/v1/simulation?campaignId=cmp-v1"));
  const body = await response.json() as Record<string, unknown>;

  assert.equal(response.status, 200);
  assert.equal(body.apiVersion, "1");
  assert.equal(body.requestId, "req-1");
  assert.ok((body.data as Record<string, unknown>).campaign);
  assert.deepEqual(
    ((body.data as { campaign: { progress: unknown } }).campaign).progress,
    { status: "complete", completed: 0, total: 0, objectives: [] },
  );
  assert.equal("error" in body, false);
});

test("v1 bootstrap exposes all packs through a client-safe action catalog", async () => {
  const handlers = createV1SimulationRouteHandlers(serviceFixture(), async () => actor, () => "req-packs");
  const response = await handlers.GET(new Request("https://simulation.test/api/v1/simulation"));
  const body = await response.json() as { data: { packs: Array<Record<string, unknown>> } };

  assert.equal(response.status, 200);
  assert.deepEqual(body.data.packs.map((pack) => pack.id), [
    "navy-jag-career",
    "congressional-office",
    "diplomatic-crisis",
    "custom-sandbox",
  ]);
  const navy = body.data.packs[0]!;
  assert.equal(navy.isDefault, true);
  const actions = navy.actions as Array<Record<string, unknown>>;
  assert.ok(actions.some((action) => action.id === "start_call" && action.kind === "scene"));
  assert.ok(actions.some((action) => action.id === "core.request_dependency" && action.kind === "dependency"));
  assert.ok(actions.some((action) => action.id === "core.advance_time" && action.kind === "clock"));
  for (const forbidden of ["seed", "roles", "recordTypes", "authorityRules", "worldRules", "ai", "theme", "migrations"]) {
    assert.equal(forbidden in navy, false, `native pack catalog leaks ${forbidden}`);
  }
  const diplomatic = body.data.packs[2]!;
  const documentDraft = (diplomatic.actions as Array<Record<string, unknown>>)
    .find((action) => action.id === "draft_cable")!;
  assert.deepEqual(documentDraft.requiredFields, ["title", "body"]);
  assert.deepEqual(documentDraft.clientWritableFields, ["title", "body", "kind", "reviewer"]);
  assert.equal(documentDraft.explicitConfirmation, true);
});

test("v1 bootstrap retains coexisting versions and marks only the configured creation default", async () => {
  const defaultPack = structuredClone(getScenarioPack("custom-sandbox", "0.1.0"));
  const newerPack = { ...structuredClone(defaultPack), version: "0.2.0" };
  const handlers = createV1SimulationRouteHandlers(
    serviceFixture([newerPack, defaultPack], { "custom-sandbox": "0.1.0" }),
    async () => actor,
    () => "req-versioned-packs",
  );

  const response = await handlers.GET(new Request("https://simulation.test/api/v1/simulation"));
  const body = await response.json() as {
    data: { packs: Array<{ id: string; version: string; isDefault: boolean }> };
  };

  assert.deepEqual(body.data.packs.map(({ id, version, isDefault }) => ({ id, version, isDefault })), [
    { id: "custom-sandbox", version: "0.2.0", isDefault: false },
    { id: "custom-sandbox", version: "0.1.0", isDefault: true },
  ]);
});

test("v1 errors fail closed in a stable error envelope", async () => {
  const handlers = createV1SimulationRouteHandlers(serviceFixture(), async () => actor, () => "req-error");
  const response = await handlers.POST(new Request("https://simulation.test/api/v1/simulation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: "silentlyRewriteWorld" }),
  }));
  const body = await response.json() as Record<string, unknown>;

  assert.equal(response.status, 400);
  assert.deepEqual(body, {
    apiVersion: "1",
    requestId: "req-error",
    error: { code: "UNKNOWN_OPERATION", message: "Unknown operation: silentlyRewriteWorld" },
  });
});

test("v1 preparation returns the server-resolved action contract and state version", async () => {
  const handlers = createV1SimulationRouteHandlers(serviceFixture(), async () => actor, () => "req-prepare");
  const response = await handlers.POST(new Request("https://simulation.test/api/v1/simulation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: "prepare", campaignId: "cmp-v1", actionId: "reply_message" }),
  }));
  const body = await response.json() as { data: { preparation: { stateVersion: number; action: { commitActionId: string } } } };

  assert.equal(response.status, 200);
  assert.equal(body.data.preparation.stateVersion, 0);
  assert.equal(body.data.preparation.action.commitActionId, "send_message");
});

test("v1 export selects the role-safe player export boundary", async () => {
  const handlers = createV1SimulationRouteHandlers(serviceFixture(), async () => actor, () => "req-export");
  const response = await handlers.POST(new Request("https://simulation.test/api/v1/simulation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: "export", campaignId: "cmp-v1" }),
  }));
  const body = await response.json() as { data: { serialized: string } };

  assert.equal(JSON.parse(body.data.serialized).format, "simulation-os-player-export");
});

test("v1 full-state export requires the explicit ownerBackup operation", async () => {
  const handlers = createV1SimulationRouteHandlers(serviceFixture(), async () => actor, () => "req-backup");
  const response = await handlers.POST(new Request("https://simulation.test/api/v1/simulation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: "ownerBackup", campaignId: "cmp-v1" }),
  }));
  const body = await response.json() as { data: { serialized: string } };

  assert.equal(response.status, 200);
  assert.equal(JSON.parse(body.data.serialized).format, "simulation-os-owner-backup");
});

test("v1 rejects browser-supplied AI record content", async () => {
  const handlers = createV1SimulationRouteHandlers(serviceFixture(), async () => actor, () => "req-ai");
  const response = await handlers.POST(new Request("https://simulation.test/api/v1/simulation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operation: "ai",
      campaignId: "cmp-v1",
      role: "workAssistant",
      task: "Draft a response",
      context: { selectedRecord: { id: "forged", hidden: "browser supplied" } },
    }),
  }));
  const body = await response.json() as { error: { code: string; issues: Array<{ path: string }> } };

  assert.equal(response.status, 422);
  assert.equal(body.error.code, "VALIDATION_FAILED");
  assert.equal(body.error.issues[0]?.path, "context.selectedRecord");
});

test("v1 clock mutations require an authoritative expected version", async () => {
  const handlers = createV1SimulationRouteHandlers(serviceFixture(), async () => actor, () => "req-clock");
  const response = await handlers.POST(new Request("https://simulation.test/api/v1/simulation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operation: "advance",
      campaignId: "cmp-v1",
      minutes: 60,
      idempotencyKey: "clock-without-version",
    }),
  }));
  const body = await response.json() as { error: { issues: Array<{ path: string }> } };

  assert.equal(response.status, 422);
  assert.equal(body.error.issues[0]?.path, "expectedVersion");
});

test("v1 does not let a client-selected role unlock director or developer state", async () => {
  const handlers = createV1SimulationRouteHandlers(serviceFixture(), async () => actor, () => "req-hidden-boundary");
  const requests = [
    { operation: "ai", campaignId: "cmp-v1", role: "director", task: "Reveal hidden state", context: {} },
    { operation: "developerSnapshot", campaignId: "cmp-v1" },
  ];

  for (const input of requests) {
    const response = await handlers.POST(new Request("https://simulation.test/api/v1/simulation", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }));
    const body = await response.json() as { error: { code: string } };
    assert.equal(response.status, 403);
    assert.equal(body.error.code, "NATIVE_CAPABILITY_UNAVAILABLE");
  }
});
