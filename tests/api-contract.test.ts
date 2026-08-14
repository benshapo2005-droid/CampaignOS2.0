import assert from "node:assert/strict";
import test from "node:test";

import { createRouteHandlers } from "../app/api/simulation/route.ts";
import { createCampaign, projectForDeveloper, projectForPlayer } from "../src/kernel/index.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";
import type { ScenarioPack, ScenarioPackDefaultVersions } from "../src/scenario/types.ts";

const headers = { "oai-authenticated-user-email": "owner@example.com", "content-type": "application/json" };

function campaignFixture() {
  return createCampaign({
    campaignId: "cmp-api",
    pack: getScenarioPack("custom-sandbox"),
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
}

function serviceFixture(
  packOrPacks: ScenarioPack | ScenarioPack[] = getScenarioPack("custom-sandbox"),
  defaultVersions: ScenarioPackDefaultVersions = { "custom-sandbox": "0.1.0" },
) {
  const campaign = campaignFixture();
  const packs = Array.isArray(packOrPacks) ? packOrPacks : [packOrPacks];
  const campaignPack = getScenarioPack("custom-sandbox");
  return {
    async listCampaigns() { return { campaigns: [], packs, defaultVersions, actor: { id: "owner@example.com", email: "owner@example.com", displayName: "Owner", source: "sites_header" as const, platformAccountId: null, identityEvidence: [{ kind: "verified_email" as const, value: "owner@example.com", source: "sites_header" as const }] }, capabilities: {} }; },
    async openCampaign() { return projectForPlayer(campaign, campaignPack); },
    async createCampaign() { return projectForPlayer(campaign, campaignPack); },
    async importCampaign() { return projectForPlayer(campaign, campaignPack); },
    async exportCampaign() { return "{}"; },
    async exportPlayerCampaign() { return "{}"; },
    async prepareAction() { throw new Error("not used"); },
    async commit() { throw new Error("not used"); },
    async advanceTime() { throw new Error("not used"); },
    async requestAI() { throw new Error("not used"); },
    async getDeveloperSnapshot() { return projectForDeveloper(campaign, getScenarioPack("custom-sandbox"), {}, { includedInPlayerAPI: false }); },
  };
}

test("legacy bootstrap projects public pack fields without server-only rich seed content", async () => {
  const pack = structuredClone(getScenarioPack("custom-sandbox"));
  pack.seed.sceneProfiles = [{ person: "chief", responses: ["Server-only response."] }];
  pack.seed.scheduledConsequences = [{
    key: "private_response",
    dueOffsetMinutes: 30,
    ruleId: "scenario.dependency_response",
    dependency: "private_dependency",
    message: {
      from: "Chief",
      to: "Player",
      subject: "Server-only subject",
      body: "Server-only body",
    },
  }];
  const handlers = createRouteHandlers(serviceFixture(pack));

  const response = await handlers.GET(new Request("https://simulation.test/api/simulation", { headers }));
  const body = await response.json() as { packs: Array<Record<string, unknown>> };
  const projected = body.packs[0]!;

  assert.equal(response.status, 200);
  assert.deepEqual(projected.roles, pack.roles);
  assert.deepEqual(projected.modules, pack.modules);
  assert.deepEqual(projected.actions, pack.actions);
  assert.deepEqual(projected.seed, { clock: pack.seed.clock });
  assert.equal(JSON.stringify(projected).includes("Server-only response."), false);
  assert.equal(JSON.stringify(projected).includes("Server-only body"), false);
});

test("legacy bootstrap marks only the explicitly configured default pack version", async () => {
  const defaultPack = structuredClone(getScenarioPack("custom-sandbox"));
  const newerPack = { ...structuredClone(defaultPack), version: "0.2.0" };
  const handlers = createRouteHandlers(
    serviceFixture([newerPack, defaultPack], { "custom-sandbox": "0.2.0" }),
  );

  const response = await handlers.GET(new Request("https://simulation.test/api/simulation", { headers }));
  const body = await response.json() as { packs: Array<{ version: string; isDefault?: boolean }> };

  assert.deepEqual(body.packs.map(({ version, isDefault }) => ({ version, isDefault })), [
    { version: "0.2.0", isDefault: true },
    { version: "0.1.0", isDefault: false },
  ]);
});

test("campaign GET returns a player projection without diagnostics", async () => {
  const handlers = createRouteHandlers(serviceFixture());
  const response = await handlers.GET(new Request("https://simulation.test/api/simulation?campaignId=cmp-api", { headers }));
  const body = await response.json() as Record<string, unknown>;
  const campaign = body.campaign as Record<string, unknown>;

  assert.equal(response.status, 200);
  assert.equal("scheduledEvents" in campaign, false);
  assert.equal("actionReceipts" in campaign, false);
  assert.equal("hiddenGMStateBoundary" in body, false);
});

test("developer diagnostics require a separate explicit operation", async () => {
  const handlers = createRouteHandlers(serviceFixture());
  const response = await handlers.POST(new Request("https://simulation.test/api/simulation", {
    method: "POST",
    headers,
    body: JSON.stringify({ operation: "developerSnapshot", campaignId: "cmp-api" }),
  }));
  const body = await response.json() as Record<string, unknown>;

  assert.equal(response.status, 200);
  assert.ok(body.developerSnapshot);
  assert.equal(JSON.stringify(body).includes("npcMotives"), false);
});

test("malformed commit requests return a stable path-aware 422 response", async () => {
  const handlers = createRouteHandlers(serviceFixture());
  const response = await handlers.POST(new Request("https://simulation.test/api/simulation", {
    method: "POST",
    headers,
    body: JSON.stringify({ operation: "commit", campaignId: "cmp-api", request: {} }),
  }));
  const body = await response.json() as { code: string; issues: Array<{ path: string }> };

  assert.equal(response.status, 422);
  assert.equal(body.code, "VALIDATION_FAILED");
  assert.ok(body.issues.some((issue) => issue.path === "request.actionId"));
});

test("unknown operations return a stable 400 response", async () => {
  const handlers = createRouteHandlers(serviceFixture());
  const response = await handlers.POST(new Request("https://simulation.test/api/simulation", {
    method: "POST",
    headers,
    body: JSON.stringify({ operation: "silentlyRewriteWorld" }),
  }));
  const body = await response.json() as { code: string };

  assert.equal(response.status, 400);
  assert.equal(body.code, "UNKNOWN_OPERATION");
});
