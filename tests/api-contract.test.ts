import assert from "node:assert/strict";
import test from "node:test";

import { createRouteHandlers } from "../app/api/simulation/route.ts";
import { createCampaign, projectForDeveloper, projectForPlayer } from "../src/kernel/index.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";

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

function serviceFixture() {
  const campaign = campaignFixture();
  return {
    async listCampaigns() { return { campaigns: [], packs: [getScenarioPack("custom-sandbox")], actor: { id: "owner@example.com", email: "owner@example.com", displayName: "Owner", source: "sites_header" as const, platformAccountId: null, identityEvidence: [{ kind: "verified_email" as const, value: "owner@example.com", source: "sites_header" as const }] }, capabilities: {} }; },
    async openCampaign() { return projectForPlayer(campaign); },
    async createCampaign() { return projectForPlayer(campaign); },
    async importCampaign() { return projectForPlayer(campaign); },
    async exportCampaign() { return "{}"; },
    async exportPlayerCampaign() { return "{}"; },
    async prepareAction() { throw new Error("not used"); },
    async commit() { throw new Error("not used"); },
    async advanceTime() { throw new Error("not used"); },
    async requestAI() { throw new Error("not used"); },
    async getDeveloperSnapshot() { return projectForDeveloper(campaign, getScenarioPack("custom-sandbox"), {}, { includedInPlayerAPI: false }); },
  };
}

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
