import assert from "node:assert/strict";
import test from "node:test";

import { DefaultSimulationApplicationService } from "../src/application/simulation-service.ts";
import { CatchUpClockSchedulerAdapter } from "../src/adapters/clock-scheduler.ts";
import type { CampaignSummary, PersistenceAdapter, PersistenceHealth } from "../src/adapters/persistence.ts";
import type { StoredFileRecord } from "../src/adapters/persistence-types.ts";
import type { AuthenticatedActor } from "../src/adapters/authentication.ts";
import { commitAction, createCampaign } from "../src/kernel/index.ts";
import type { CampaignState } from "../src/kernel/types.ts";
import { addMinutes } from "../src/kernel/util.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";

const actor: AuthenticatedActor = {
  id: "owner-1",
  email: "owner@example.com",
  displayName: "Owner",
  source: "sites_header",
  platformAccountId: null,
  identityEvidence: [
    { kind: "verified_email", value: "owner@example.com", source: "sites_header" },
  ],
};

class MemoryPersistence implements PersistenceAdapter {
  campaign: CampaignState;
  hidden = { npcMotives: { supervisor: "withhold approval" } };
  saveAttempts = 0;
  conflictAfterSaving = false;
  resolvedOwnerId = "owner-1";
  resolveOwnerCalls = 0;

  constructor(campaign: CampaignState) { this.campaign = structuredClone(campaign); }
  async resolveOwner() {
    this.resolveOwnerCalls += 1;
    return { id: this.resolvedOwnerId, matchedBy: "verified_email" as const, migratedLegacyKeys: ["owner@example.com"] };
  }
  async listCampaigns(): Promise<CampaignSummary[]> { return [{ id: this.campaign.campaignId, title: this.campaign.title, scenarioPackId: this.campaign.scenarioPackId, scenarioPackVersion: this.campaign.scenarioPackVersion, stateVersion: this.campaign.stateVersion, updatedAt: "2030-01-01T09:00:00.000Z" }]; }
  async loadCampaign(_ownerId: string, campaignId: string) { return campaignId === this.campaign.campaignId ? structuredClone(this.campaign) : null; }
  async createCampaignBundle(_ownerId: string, campaign: CampaignState, hidden: Record<string, unknown>) { this.campaign = structuredClone(campaign); this.hidden = structuredClone(hidden) as typeof this.hidden; }
  async saveCampaignBundle(_ownerId: string, campaign: CampaignState, expectedVersion: number) {
    this.saveAttempts += 1;
    if (this.campaign.stateVersion !== expectedVersion) return false;
    this.campaign = structuredClone(campaign);
    if (this.conflictAfterSaving) { this.conflictAfterSaving = false; return false; }
    return true;
  }
  async loadHiddenGMState() { return structuredClone(this.hidden); }
  async listStoredFiles(): Promise<StoredFileRecord[]> { return []; }
  async loadStoredFile(): Promise<StoredFileRecord | null> { return null; }
  async createStoredFile(): Promise<void> { throw new Error("not used by simulation service tests"); }
  async finalizeStoredFile(): Promise<StoredFileRecord> { throw new Error("not used by simulation service tests"); }
  async markStoredFileFailed(): Promise<void> { throw new Error("not used by simulation service tests"); }
  async markStoredFileDeleted(): Promise<void> { throw new Error("not used by simulation service tests"); }
  async checkHealth(): Promise<PersistenceHealth> { return { ok: true }; }
}

function campaignFixture() {
  return createCampaign({
    campaignId: "cmp-application",
    pack: getScenarioPack("navy-jag-career"),
    roleId: "junior-jag",
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
}

function service(store: PersistenceAdapter) {
  return new DefaultSimulationApplicationService({
    persistence: store,
    scheduler: new CatchUpClockSchedulerAdapter(),
  });
}

test("opening a campaign performs due catch-up then returns only a player projection", async () => {
  const sent = commitAction(campaignFixture(), getScenarioPack("navy-jag-career"), {
    actionId: "send_message",
    expectedVersion: 0,
    idempotencyKey: "application-send-1",
    confirmed: true,
    payload: { subject: "Record request", body: "Please provide the record." },
  }).campaign;
  sent.clock.ts = addMinutes(sent.clock.ts, 180);
  const store = new MemoryPersistence(sent);

  const opened = await service(store).openCampaign(actor, sent.campaignId);

  assert.equal(opened.stateVersion, 2);
  assert.equal("scheduledEvents" in opened, false);
  assert.equal("actionReceipts" in opened, false);
  assert.equal(store.saveAttempts, 1);
});

test("application operations resolve a stable owner before accessing campaign storage", async () => {
  const store = new MemoryPersistence(campaignFixture());
  store.resolvedOwnerId = "owner-stable-1";
  const originalLoad = store.loadCampaign.bind(store);
  store.loadCampaign = async (ownerId: string, campaignId: string) =>
    ownerId === "owner-stable-1" ? originalLoad(ownerId, campaignId) : null;

  const opened = await service(store).openCampaign(actor, "cmp-application");

  assert.equal(opened.campaignId, "cmp-application");
  assert.equal(store.resolveOwnerCalls, 1);
});

test("an optimistic conflict caused by a lost response recovers the exact replay", async () => {
  const store = new MemoryPersistence(campaignFixture());
  store.conflictAfterSaving = true;

  const response = await service(store).commit(actor, {
    campaignId: "cmp-application",
    actionId: "send_message",
    expectedVersion: 0,
    idempotencyKey: "lost-response-1",
    confirmed: true,
    payload: { subject: "Availability", body: "I am available at 1400." },
  });

  assert.equal(response.replayed, true);
  assert.equal(response.receipt.idempotencyKey, "lost-response-1");
  assert.equal(response.campaign.records.messages.filter((message) => message.direction === "sent").length, 1);
});

test("developer diagnostics are a separate projection and never include hidden values", async () => {
  const store = new MemoryPersistence(campaignFixture());
  const snapshot = await service(store).getDeveloperSnapshot(actor, "cmp-application");

  assert.ok(Array.isArray(snapshot.actionReceipts));
  assert.equal(JSON.stringify(snapshot).includes("withhold approval"), false);
  assert.equal("hiddenGMState" in snapshot, false);
});

test("scene turns ignore browser-supplied NPC dialogue and use validated orchestration output", async () => {
  const pack = getScenarioPack("navy-jag-career");
  const started = commitAction(campaignFixture(), pack, {
    actionId: "start_call",
    expectedVersion: 0,
    idempotencyKey: "application-start-scene",
    confirmed: true,
    payload: { participant: "Supervisor", purpose: "Case review" },
  }).campaign;
  const store = new MemoryPersistence(started);

  const response = await service(store).commit(actor, {
    campaignId: "cmp-application",
    actionId: "core.scene_turn",
    expectedVersion: 1,
    idempotencyKey: "application-scene-turn",
    confirmed: false,
    payload: { playerText: "Can the review finish today?", npcText: "Browser-authored answer" },
  });

  const transcript = response.campaign.activeScene?.transcript ?? [];
  assert.equal(transcript.some((turn) => turn.text === "Browser-authored answer"), false);
  assert.equal(transcript[0]?.speaker, "player");
  assert.equal(transcript[1]?.speaker, "npc");
});
