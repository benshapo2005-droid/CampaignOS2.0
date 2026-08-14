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
import { fingerprint } from "../src/kernel/util.ts";
import { getScenarioPack, ScenarioPackVersionUnavailableError } from "../src/scenario/registry.ts";
import type { AIProposal, AIRequest } from "../src/ai/types.ts";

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
  async beginStoredFileDeletion(): Promise<void> { throw new Error("not used by simulation service tests"); }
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

function service(store: PersistenceAdapter, aiOrchestrator?: (request: AIRequest) => Promise<AIProposal>) {
  return new DefaultSimulationApplicationService({
    persistence: store,
    scheduler: new CatchUpClockSchedulerAdapter(),
    aiOrchestrator,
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

test("repeated opens do not commit state for a due deferred scenario rule", async () => {
  const campaign = campaignFixture();
  campaign.dependencies.push({
    id: "dependency-deferred-scenario",
    type: "information_request",
    title: "Deferred scenario response",
    requestedFrom: "person-scenario",
    createdAt: campaign.clock.ts,
    dueAt: campaign.clock.ts,
    status: "pending",
    resolvedAt: null,
    sourceEventId: campaign.eventLog[0]!.id,
  });
  campaign.scheduledEvents.push({
    id: "scheduled-deferred-scenario",
    dueAt: campaign.clock.ts,
    ruleId: "scenario.dependency_response",
    causeEventId: campaign.eventLog[0]!.id,
    status: "pending",
    payload: { dependencyId: "dependency-deferred-scenario" },
    fingerprint: "deferred-scenario-fingerprint",
  });
  const initialEventCount = campaign.eventLog.length;
  const initialReceiptCount = campaign.actionReceipts.length;
  const store = new MemoryPersistence(campaign);
  const application = service(store);

  const first = await application.openCampaign(actor, campaign.campaignId);
  const second = await application.openCampaign(actor, campaign.campaignId);

  assert.equal(first.stateVersion, campaign.stateVersion);
  assert.equal(second.stateVersion, campaign.stateVersion);
  assert.equal(store.campaign.stateVersion, campaign.stateVersion);
  assert.equal(store.campaign.eventLog.length, initialEventCount);
  assert.equal(store.campaign.actionReceipts.length, initialReceiptCount);
  assert.equal(store.campaign.scheduledEvents[0]?.status, "pending");
  assert.equal(store.campaign.dependencies[0]?.status, "pending");
  assert.equal(store.saveAttempts, 0);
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

test("preparation fails closed when the campaign pack version is not installed", async () => {
  const campaign = campaignFixture();
  campaign.scenarioPackVersion = "99.0.0";
  const store = new MemoryPersistence(campaign);

  await assert.rejects(
    () => service(store).prepareAction(actor, campaign.campaignId, "reply_message"),
    /Scenario Pack version is not installed: navy-jag-career@99\.0\.0/,
  );
});

test("every player projection operation fails closed when the campaign's exact pack version is unavailable", async () => {
  const campaign = campaignFixture();
  campaign.scenarioPackVersion = "99.0.0";
  const application = service(new MemoryPersistence(campaign));
  const operations: Array<[string, () => Promise<unknown>]> = [
    ["open", () => application.openCampaign(actor, campaign.campaignId)],
    ["export", () => application.exportPlayerCampaign(actor, campaign.campaignId)],
    ["commit", () => application.commit(actor, {
      campaignId: campaign.campaignId,
      actionId: "send_message",
      expectedVersion: campaign.stateVersion,
      idempotencyKey: "missing-pack-commit",
      confirmed: true,
      payload: { subject: "Subject", body: "Body" },
    })],
    ["advance", () => application.advanceTime(actor, {
      campaignId: campaign.campaignId,
      expectedVersion: campaign.stateVersion,
      minutes: 30,
      idempotencyKey: "missing-pack-advance",
    })],
  ];

  for (const [operation, invoke] of operations) {
    await assert.rejects(
      invoke,
      (error: unknown) =>
        error instanceof ScenarioPackVersionUnavailableError &&
        /navy-jag-career@99\.0\.0/.test(error.message),
      `${operation} must resolve the exact installed pack before projecting`,
    );
  }
});

test("player export contains only the role-safe campaign projection", async () => {
  const store = new MemoryPersistence(campaignFixture());

  const serialized = await service(store).exportPlayerCampaign(actor, "cmp-application");
  const exported = JSON.parse(serialized) as Record<string, unknown>;
  const campaign = exported.campaign as Record<string, unknown>;

  assert.equal(exported.format, "simulation-os-player-export");
  assert.equal(exported.formatVersion, 1);
  assert.equal(campaign.campaignId, "cmp-application");
  assert.deepEqual(campaign.progress, { status: "complete", completed: 0, total: 0, objectives: [] });
  assert.equal("scheduledEvents" in campaign, false);
  assert.equal("eventLog" in campaign, false);
  assert.equal("actionReceipts" in campaign, false);
  assert.equal(JSON.stringify(exported).includes("withhold approval"), false);
});

test("AI context resolves selected records from authoritative player-visible state", async () => {
  const campaign = campaignFixture();
  const selectedRecordId = campaign.records.messages[0]?.id;
  assert.ok(selectedRecordId);
  const store = new MemoryPersistence(campaign);

  const proposal = await service(store).requestAI(actor, {
    campaignId: campaign.campaignId,
    role: "workAssistant",
    task: "Draft a response based on this record.",
    context: { selectedRecordId },
  });

  assert.ok(proposal.contextSummary.fieldsShared.includes("selectedRecord"));
  await assert.rejects(
    () => service(store).requestAI(actor, {
      campaignId: campaign.campaignId,
      role: "workAssistant",
      task: "Use a missing record.",
      context: { selectedRecordId: "record-not-visible" },
    }),
    /Selected record is not available/,
  );
});

test("player-facing AI receives only player-visible recent events", async () => {
  const committed = commitAction(campaignFixture(), getScenarioPack("navy-jag-career"), {
    actionId: "send_message",
    expectedVersion: 0,
    idempotencyKey: "ai-visible-event",
    confirmed: true,
    payload: { subject: "Visible", body: "Player-visible event." },
  }).campaign;
  const visible = committed.eventLog.at(-1);
  assert.ok(visible);
  committed.eventLog.push({
    ...structuredClone(visible),
    id: "evt-hidden-ai-context",
    visibility: "developer",
    payload: { gmSecret: "must not enter player-facing AI context" },
  });
  let captured: AIRequest | undefined;
  const aiOrchestrator = async (request: AIRequest): Promise<AIProposal> => {
    captured = structuredClone(request);
    return {
      role: request.role,
      authority: "proposal_only",
      provider: "test",
      modelRole: "test",
      output: {},
      contextSummary: { fieldsShared: Object.keys(request.context), hiddenStateIncluded: false },
    };
  };

  await service(new MemoryPersistence(committed), aiOrchestrator).requestAI(actor, {
    campaignId: committed.campaignId,
    role: "workAssistant",
    task: "Review recent activity.",
  });

  assert.ok(captured);
  assert.equal(JSON.stringify(captured.context).includes("must not enter"), false);
  assert.equal((captured.context.recentEvents ?? []).every((event) =>
    typeof event === "object" && event !== null && "visibility" in event && event.visibility === "player"
  ), true);
});

test("prepared actions and clock mutations are revalidated against authoritative version", async () => {
  const store = new MemoryPersistence(campaignFixture());
  const application = service(store);
  const preparation = await application.prepareAction(actor, "cmp-application", "send_message");

  await application.commit(actor, {
    campaignId: "cmp-application",
    actionId: preparation.action.commitActionId ?? preparation.action.actionId,
    expectedVersion: preparation.stateVersion,
    idempotencyKey: "prepared-first-commit",
    confirmed: true,
    payload: { subject: "First", body: "Committed after preparation." },
  });

  await assert.rejects(
    () => application.commit(actor, {
      campaignId: "cmp-application",
      actionId: preparation.action.commitActionId ?? preparation.action.actionId,
      expectedVersion: preparation.stateVersion,
      idempotencyKey: "prepared-stale-commit",
      confirmed: true,
      payload: { subject: "Stale", body: "Must be prepared again." },
    }),
    /current version 1/,
  );

  await assert.rejects(
    () => application.advanceTime(actor, {
      campaignId: "cmp-application",
      expectedVersion: 0,
      minutes: 60,
      idempotencyKey: "stale-clock-advance",
    }),
    /current version 1/,
  );
});

test("a lost clock response can replay without advancing time twice", async () => {
  const store = new MemoryPersistence(campaignFixture());
  const application = service(store);
  const command = {
    campaignId: "cmp-application",
    expectedVersion: 0,
    minutes: 60,
    idempotencyKey: "clock-lost-response",
  };

  const first = await application.advanceTime(actor, command);
  const replay = await application.advanceTime(actor, command);

  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  assert.equal(replay.campaign.stateVersion, 1);
  assert.equal(replay.campaign.clock.ts, first.campaign.clock.ts);
});

test("a lost clock save response reloads and returns the exact replay", async () => {
  const store = new MemoryPersistence(campaignFixture());
  store.conflictAfterSaving = true;

  const response = await service(store).advanceTime(actor, {
    campaignId: "cmp-application",
    expectedVersion: 0,
    minutes: 60,
    idempotencyKey: "clock-lost-save-response",
  });

  assert.equal(response.replayed, true);
  assert.equal(response.receipt.idempotencyKey, "clock-lost-save-response");
  assert.equal(response.campaign.stateVersion, 1);
});

test("scene retry admission replays before invoking AI again", async () => {
  const pack = getScenarioPack("navy-jag-career");
  const started = commitAction(campaignFixture(), pack, {
    actionId: "start_call",
    expectedVersion: 0,
    idempotencyKey: "scene-admission-start",
    confirmed: true,
    payload: { participant: "Supervisor", purpose: "Case review" },
  }).campaign;
  let calls = 0;
  const aiOrchestrator = async (request: AIRequest): Promise<AIProposal> => {
    calls += 1;
    return {
      role: request.role,
      authority: "proposal_only",
      provider: "test",
      modelRole: "test",
      output: { npcText: `Nondeterministic response ${calls}` },
      contextSummary: { fieldsShared: Object.keys(request.context), hiddenStateIncluded: false },
    };
  };
  const application = service(new MemoryPersistence(started), aiOrchestrator);
  const command = {
    campaignId: started.campaignId,
    actionId: "core.scene_turn",
    expectedVersion: 1,
    idempotencyKey: "scene-admission-turn",
    confirmed: false,
    payload: { playerText: "Can the review finish today?" },
  };

  const first = await application.commit(actor, command);
  const replay = await application.commit(actor, command);

  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  assert.equal(calls, 1);
  await assert.rejects(
    () => application.commit(actor, { ...command, payload: { playerText: "Changed retry payload" } }),
    /already used for a different payload/,
  );
  assert.equal(calls, 1);
});

test("scene retry admission supports legacy receipts that fingerprinted server dialogue", async () => {
  const pack = getScenarioPack("navy-jag-career");
  const started = commitAction(campaignFixture(), pack, {
    actionId: "start_call",
    expectedVersion: 0,
    idempotencyKey: "legacy-scene-start",
    confirmed: true,
    payload: { participant: "Supervisor", purpose: "Case review" },
  }).campaign;
  const legacyPayload = { playerText: "Can the review finish today?", npcText: "Legacy committed reply" };
  const committed = commitAction(started, pack, {
    actionId: "core.scene_turn",
    expectedVersion: 1,
    idempotencyKey: "legacy-scene-turn",
    confirmed: false,
    trustedServerFields: ["npcText"],
    payload: legacyPayload,
  }).campaign;
  const receipt = committed.actionReceipts.at(-1);
  assert.ok(receipt);
  receipt.requestFingerprint = fingerprint({ actionId: "core.scene_turn", payload: legacyPayload });
  let aiCalls = 0;
  const aiOrchestrator = async (request: AIRequest): Promise<AIProposal> => {
    aiCalls += 1;
    return {
      role: request.role,
      authority: "proposal_only",
      provider: "test",
      modelRole: "test",
      output: { npcText: "must not run" },
      contextSummary: { fieldsShared: [], hiddenStateIncluded: false },
    };
  };
  const application = service(new MemoryPersistence(committed), aiOrchestrator);
  const command = {
    campaignId: committed.campaignId,
    actionId: "core.scene_turn",
    expectedVersion: 1,
    idempotencyKey: "legacy-scene-turn",
    confirmed: false,
    payload: { playerText: "Can the review finish today?" },
  };

  const replay = await application.commit(actor, command);

  assert.equal(replay.replayed, true);
  assert.equal(aiCalls, 0);
  await assert.rejects(
    () => application.commit(actor, { ...command, payload: { playerText: "Changed legacy retry" } }),
    /already used for a different payload/,
  );
  assert.equal(aiCalls, 0);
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

test("Navy JAG native acceptance loop prepares, confirms, commits, and reloads authoritative scene state", async () => {
  const store = new MemoryPersistence(campaignFixture());
  const application = service(store, async (request) => ({
    role: request.role,
    authority: "proposal_only",
    provider: "acceptance-fixture",
    modelRole: "scene-actor",
    output: { npcText: "Bring me the draft and the governing instruction by 1400." },
    contextSummary: { fieldsShared: Object.keys(request.context), hiddenStateIncluded: false },
  }));

  const bootstrap = await application.listCampaigns(actor);
  assert.equal(bootstrap.campaigns[0]?.scenarioPackId, "navy-jag-career");
  const opened = await application.openCampaign(actor, "cmp-application");
  assert.equal("scheduledEvents" in opened, false);

  const start = await application.prepareAction(actor, opened.campaignId, "start_call");
  const started = await application.commit(actor, {
    campaignId: opened.campaignId,
    actionId: start.action.commitActionId ?? start.action.actionId,
    expectedVersion: start.stateVersion,
    idempotencyKey: "navy-acceptance-start",
    confirmed: true,
    payload: { participant: "Supervisor", purpose: "Review advice" },
  });
  assert.equal(started.campaign.activeScene?.purpose, "Review advice");

  const turn = await application.prepareAction(actor, opened.campaignId, "core.scene_turn");
  assert.deepEqual(turn.action.requiredFields, ["playerText"]);
  const spoke = await application.commit(actor, {
    campaignId: opened.campaignId,
    actionId: turn.action.actionId,
    expectedVersion: turn.stateVersion,
    idempotencyKey: "navy-acceptance-turn",
    confirmed: false,
    payload: { playerText: "What do you need next?" },
  });
  assert.deepEqual(spoke.campaign.activeScene?.transcript.map(({ speaker }) => speaker), ["player", "npc"]);

  const close = await application.prepareAction(actor, opened.campaignId, "core.close_scene");
  await application.commit(actor, {
    campaignId: opened.campaignId,
    actionId: close.action.actionId,
    expectedVersion: close.stateVersion,
    idempotencyKey: "navy-acceptance-close",
    confirmed: true,
    payload: { summary: "Supervisor requested the draft and authority.", createFollowUp: true },
  });
  const reloaded = await application.openCampaign(actor, opened.campaignId);
  assert.equal(reloaded.activeScene, null);
  assert.equal(reloaded.records.interactions.length, 1);
  assert.equal(reloaded.records.tasks.some((task) => task.title.includes("Review advice")), true);
  assert.equal(reloaded.stateVersion, 3);
});
