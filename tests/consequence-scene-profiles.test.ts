import assert from "node:assert/strict";
import test from "node:test";

import type { PersistenceAdapter } from "../src/adapters/persistence.ts";
import { CatchUpClockSchedulerAdapter } from "../src/adapters/clock-scheduler.ts";
import { DefaultSimulationApplicationService } from "../src/application/simulation-service.ts";
import type { AIProposal, AIRequest } from "../src/ai/types.ts";
import {
  advanceAndCatchUp,
  commitAction,
  createCampaign,
  exportCampaign,
  importCampaign,
} from "../src/kernel/index.ts";
import type { CampaignState, ScheduledEvent } from "../src/kernel/types.ts";
import { resolveScheduledRule } from "../src/kernel/scheduled-rules.ts";
import { createScenarioPackRegistry, getScenarioPack } from "../src/scenario/registry.ts";
import type { ScenarioPack } from "../src/scenario/types.ts";

const actor = {
  id: "owner-1",
  email: "owner@example.com",
  displayName: "Owner",
  source: "sites_header" as const,
  platformAccountId: null,
  identityEvidence: [{
    kind: "verified_email" as const,
    value: "owner@example.com",
    source: "sites_header" as const,
  }],
};

class MemoryPersistence implements PersistenceAdapter {
  campaign: CampaignState;
  saveAttempts = 0;

  constructor(campaign: CampaignState) { this.campaign = structuredClone(campaign); }
  async resolveOwner() { return { id: "owner-1", matchedBy: "verified_email" as const, migratedLegacyKeys: [] }; }
  async listCampaigns() { return []; }
  async loadCampaign(_ownerId: string, campaignId: string) {
    return campaignId === this.campaign.campaignId ? structuredClone(this.campaign) : null;
  }
  async createCampaignBundle(_ownerId: string, campaign: CampaignState) { this.campaign = structuredClone(campaign); }
  async saveCampaignBundle(_ownerId: string, campaign: CampaignState, expectedVersion: number) {
    this.saveAttempts += 1;
    if (this.campaign.stateVersion !== expectedVersion) return false;
    this.campaign = structuredClone(campaign);
    return true;
  }
  async loadHiddenGMState() { return {}; }
  async listStoredFiles() { return []; }
  async loadStoredFile() { return null; }
  async createStoredFile(): Promise<void> { throw new Error("not used"); }
  async finalizeStoredFile(): Promise<never> { throw new Error("not used"); }
  async markStoredFileFailed(): Promise<void> { throw new Error("not used"); }
  async beginStoredFileDeletion(): Promise<void> { throw new Error("not used"); }
  async markStoredFileDeleted(): Promise<void> { throw new Error("not used"); }
  async checkHealth() { return { ok: true as const }; }
}

function campaignFixture() {
  return createCampaign({
    campaignId: "cmp-consequence-profile",
    pack: getScenarioPack("custom-sandbox"),
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2031-06-01T10:00:00.000Z",
  });
}

function dueEvent(ruleId: string): ScheduledEvent {
  return {
    id: `scheduled-${ruleId}`,
    dueAt: "2031-06-01T10:00:00.000Z",
    ruleId,
    causeEventId: "event-cause",
    status: "pending",
    payload: {},
    fingerprint: `fingerprint-${ruleId}`,
  };
}

function richPack(): ScenarioPack {
  const pack = structuredClone(getScenarioPack("custom-sandbox"));
  pack.id = "synthetic-consequence-profile";
  pack.name = "Synthetic Consequence and Profile";
  pack.version = "3.4.5";
  pack.seed = {
    clock: { ts: "2031-06-01T10:00:00.000Z", timezone: "UTC", location: "Test room" },
    people: [{
      key: "chief",
      name: "Chief Rivera",
      role: "Operations chief",
      organization: "Synthetic Office",
    }],
    dependencies: [{
      key: "records_request",
      type: "information_request",
      title: "Records request",
      requestedFrom: "chief",
      dueOffsetMinutes: 30,
    }],
    scheduledConsequences: [{
      key: "records_response",
      dueOffsetMinutes: 30,
      ruleId: "scenario.dependency_response",
      dependency: "records_request",
      message: {
        from: "Chief Rivera",
        to: "Alex Morgan",
        subject: "Records response",
        body: "The requested records are ready in the secure folder.",
      },
    }],
    sceneProfiles: [{
      person: "chief",
      responses: ["First authoritative response.", "Second authoritative response."],
    }],
  };
  return pack;
}

test("due-event admission recognizes only the four finite scheduled rules", () => {
  const scheduler = new CatchUpClockSchedulerAdapter();
  const expected = [
    ["generic.dependency_due", true],
    ["generic.response_due", true],
    ["generic.review_due", true],
    ["scenario.dependency_response", true],
    ["generic.unregistered", false],
    ["scenario.unregistered", false],
  ] as const;

  for (const [ruleId, admitted] of expected) {
    const campaign = campaignFixture();
    campaign.scheduledEvents = [dueEvent(ruleId)];
    assert.equal(scheduler.hasDueEvents(campaign), admitted, ruleId);
  }
});

test("Object prototype property names are never executable scheduled rules", () => {
  const scheduler = new CatchUpClockSchedulerAdapter();

  for (const ruleId of Object.getOwnPropertyNames(Object.prototype)) {
    const campaign = campaignFixture();
    campaign.scheduledEvents = [dueEvent(ruleId)];

    assert.equal(resolveScheduledRule(ruleId), null, ruleId);
    assert.equal(scheduler.hasDueEvents(campaign), false, ruleId);
  }
});

test("a declared dependency response is delivered once while generic replies remain canned", () => {
  const pack = richPack();
  const campaign = createCampaign({
    campaignId: "cmp-declared-response",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2031-06-01T10:00:00.000Z",
  });

  const delivered = advanceAndCatchUp(campaign, 30, "deliver-declared-response");
  const replay = advanceAndCatchUp(delivered.campaign, 30, "deliver-declared-response");
  const declaredMessages = delivered.campaign.records.messages.filter(
    (message) => message.subject === "Records response",
  );
  const resolutionEvents = delivered.campaign.eventLog.filter(
    (event) => event.type === "dependency.resolved",
  );

  assert.equal(delivered.campaign.dependencies[0]?.status, "resolved");
  assert.equal(delivered.campaign.dependencies[0]?.resolvedAt, "2031-06-01T10:30:00.000Z");
  assert.deepEqual(declaredMessages, [{
    id: delivered.receipt.createdIds[0],
    direction: "received",
    from: "Chief Rivera",
    to: "Alex Morgan",
    subject: "Records response",
    body: "The requested records are ready in the secure folder.",
    ts: "2031-06-01T10:30:00.000Z",
    immutable: true,
    status: "received",
  }]);
  assert.equal(resolutionEvents.length, 1);
  assert.equal(resolutionEvents[0]?.visibility, "player");
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.campaign, delivered.campaign);

  const genericPack = getScenarioPack("navy-jag-career");
  const genericCampaign = createCampaign({
    campaignId: "cmp-generic-response",
    pack: genericPack,
    roleId: "junior-jag",
    identity: { displayName: "Alex Morgan" },
    startAt: "2031-06-01T10:00:00.000Z",
  });
  const sent = commitAction(genericCampaign, genericPack, {
    actionId: "send_message",
    expectedVersion: 0,
    idempotencyKey: "generic-send",
    confirmed: true,
    payload: { subject: "Availability", body: "Please confirm availability." },
  });
  const genericDelivered = advanceAndCatchUp(sent.campaign, 110, "deliver-generic-response").campaign;
  const genericReply = genericDelivered.records.messages.at(-1);

  assert.equal(genericReply?.from, "Primary counterpart");
  assert.equal(genericReply?.to, "Alex Morgan");
  assert.equal(genericReply?.subject, "Response: Availability");
  assert.equal(
    genericReply?.body,
    "The requested external response has arrived. Review the record before taking further action.",
  );
});

test("scenario responses terminate without delivery when their dependency cannot be resolved", () => {
  const cases = ["missing", "resolved", "cancelled"] as const;

  for (const status of cases) {
    const campaign = createCampaign({
      campaignId: `cmp-terminal-${status}`,
      pack: richPack(),
      roleId: "player",
      identity: { displayName: "Alex Morgan" },
      startAt: "2031-06-01T10:00:00.000Z",
    });
    const dependency = campaign.dependencies[0]!;
    if (status === "missing") campaign.dependencies = [];
    else {
      dependency.status = status;
      dependency.resolvedAt = status === "resolved" ? "2031-06-01T10:10:00.000Z" : null;
    }

    const caughtUp = advanceAndCatchUp(campaign, 30, `terminal-${status}`).campaign;

    assert.equal(caughtUp.scheduledEvents[0]?.status, "processed", status);
    assert.equal(caughtUp.records.messages.length, 0, status);
    assert.equal(caughtUp.eventLog.some((event) => event.type === "dependency.resolved"), false, status);
    if (status !== "missing") {
      assert.equal(caughtUp.dependencies[0]?.status, status);
      assert.equal(caughtUp.dependencies[0]?.resolvedAt, dependency.resolvedAt);
    }
  }
});

test("open-time catch-up delivers a declared response once and a second open is inert", async () => {
  const pack = richPack();
  const campaign = createCampaign({
    campaignId: "cmp-open-declared-response",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2031-06-01T10:00:00.000Z",
  });
  campaign.clock.ts = "2031-06-01T10:30:00.000Z";
  const store = new MemoryPersistence(campaign);
  const scenarioPackRegistry = createScenarioPackRegistry(
    [pack],
    { [pack.id]: pack.version },
  );
  const application = new DefaultSimulationApplicationService({
    persistence: store,
    scheduler: new CatchUpClockSchedulerAdapter(),
    scenarioPackRegistry,
  });

  const first = await application.openCampaign(actor, campaign.campaignId);
  const eventCountAfterFirstOpen = store.campaign.eventLog.length;
  const second = await application.openCampaign(actor, campaign.campaignId);

  assert.equal(first.records.messages.filter((message) => message.subject === "Records response").length, 1);
  assert.equal(second.records.messages.filter((message) => message.subject === "Records response").length, 1);
  assert.equal(store.campaign.dependencies[0]?.status, "resolved");
  assert.equal(store.campaign.scheduledEvents[0]?.status, "processed");
  assert.equal(store.campaign.eventLog.filter((event) => event.type === "dependency.resolved").length, 1);
  assert.equal(store.campaign.eventLog.length, eventCountAfterFirstOpen);
  assert.equal(first.stateVersion, second.stateVersion);
  assert.equal(store.saveAttempts, 1);
});

test("scene profiles use exact-pack ordered responses before one exhausted fallback", async () => {
  const pack = richPack();
  const wrongVersion = structuredClone(pack);
  wrongVersion.version = "4.0.0";
  wrongVersion.seed.sceneProfiles = [{ person: "chief", responses: ["Wrong-version response."] }];
  const registry = createScenarioPackRegistry(
    [wrongVersion, pack],
    { [pack.id]: wrongVersion.version },
  );
  const started = commitAction(createCampaign({
    campaignId: "cmp-scene-profile",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2031-06-01T10:00:00.000Z",
  }), pack, {
    actionId: "start_scene",
    expectedVersion: 0,
    idempotencyKey: "start-profiled-scene",
    confirmed: true,
    payload: { participant: "Chief Rivera", purpose: "Records review" },
  }).campaign;
  let aiCalls = 0;
  const aiOrchestrator = async (request: AIRequest): Promise<AIProposal> => {
    aiCalls += 1;
    return {
      role: request.role,
      authority: "proposal_only",
      provider: "test",
      modelRole: "scene-model",
      output: { npcText: "Deterministic fallback response." },
      contextSummary: { fieldsShared: Object.keys(request.context), hiddenStateIncluded: false },
    };
  };
  const application = new DefaultSimulationApplicationService({
    persistence: new MemoryPersistence(started),
    scheduler: new CatchUpClockSchedulerAdapter(),
    scenarioPackRegistry: registry,
    aiOrchestrator,
  });
  const firstCommand = {
    campaignId: started.campaignId,
    actionId: "core.scene_turn",
    expectedVersion: 1,
    idempotencyKey: "profile-turn-one",
    confirmed: false,
    payload: { playerText: "What is ready?", npcText: "Browser-authored response." },
  };

  const first = await application.commit(actor, firstCommand);
  const replay = await application.commit(actor, firstCommand);
  const second = await application.commit(actor, {
    ...firstCommand,
    expectedVersion: 2,
    idempotencyKey: "profile-turn-two",
    payload: { playerText: "What happens next?" },
  });
  const exhausted = await application.commit(actor, {
    ...firstCommand,
    expectedVersion: 3,
    idempotencyKey: "profile-turn-three",
    payload: { playerText: "Anything else?", npcText: "Another browser response." },
  });

  assert.equal(first.campaign.activeScene?.transcript[1]?.text, "First authoritative response.");
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.campaign.activeScene?.transcript, first.campaign.activeScene?.transcript);
  assert.equal(second.campaign.activeScene?.transcript[3]?.text, "Second authoritative response.");
  assert.equal(exhausted.campaign.activeScene?.transcript[5]?.text, "Deterministic fallback response.");
  assert.equal(
    exhausted.campaign.activeScene?.transcript.some((turn) => turn.text.includes("Browser-authored")),
    false,
  );
  assert.equal(aiCalls, 1);
});

test("current and legacy rich imports retain configured dialogue without exposing seed identity", async () => {
  const pack = richPack();
  const original = createCampaign({
    campaignId: "cmp-profile-exported",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2031-06-01T10:00:00.000Z",
  });
  const currentSerialized = exportCampaign(original);
  const reexportedCurrent = exportCampaign(importCampaign(currentSerialized, {
    campaignId: "cmp-profile-imported-intermediate",
    availablePacks: [pack],
  }));
  const legacyBundle = JSON.parse(currentSerialized) as { campaign: { seedIdScope?: string } };
  delete legacyBundle.campaign.seedIdScope;
  const variants = [
    ["current", reexportedCurrent],
    ["legacy", JSON.stringify(legacyBundle)],
  ] as const;
  let aiCalls = 0;

  for (const [kind, serialized] of variants) {
    const imported = importCampaign(serialized, {
      campaignId: `cmp-profile-imported-${kind}`,
      availablePacks: [pack],
    });
    const started = commitAction(imported, pack, {
      actionId: "start_scene",
      expectedVersion: 0,
      idempotencyKey: `start-imported-profile-scene-${kind}`,
      confirmed: true,
      payload: { participant: "Chief Rivera", purpose: "Imported records review" },
    }).campaign;
    const application = new DefaultSimulationApplicationService({
      persistence: new MemoryPersistence(started),
      scheduler: new CatchUpClockSchedulerAdapter(),
      scenarioPackRegistry: createScenarioPackRegistry([pack], { [pack.id]: pack.version }),
      aiOrchestrator: async (request): Promise<AIProposal> => {
        aiCalls += 1;
        return {
          role: request.role,
          authority: "proposal_only",
          provider: "test",
          modelRole: "scene-model",
          output: { npcText: "Import fallback must not run." },
          contextSummary: { fieldsShared: Object.keys(request.context), hiddenStateIncluded: false },
        };
      },
    });

    const committed = await application.commit(actor, {
      campaignId: imported.campaignId,
      actionId: "core.scene_turn",
      expectedVersion: 1,
      idempotencyKey: `imported-profile-turn-${kind}`,
      confirmed: false,
      payload: { playerText: "What survived the import?" },
    });

    assert.equal(imported.campaignId, `cmp-profile-imported-${kind}`);
    assert.equal(committed.campaign.activeScene?.transcript[1]?.text, "First authoritative response.", kind);
    assert.equal("seedIdScope" in committed.campaign, false, kind);
  }
  assert.equal(aiCalls, 0);
});

test("a seeded person without a scene profile uses one existing AI fallback", async () => {
  const pack = richPack();
  delete pack.seed.sceneProfiles;
  const started = commitAction(createCampaign({
    campaignId: "cmp-scene-no-profile",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2031-06-01T10:00:00.000Z",
  }), pack, {
    actionId: "start_scene",
    expectedVersion: 0,
    idempotencyKey: "start-no-profile-scene",
    confirmed: true,
    payload: { participant: "Chief Rivera", purpose: "Records review" },
  }).campaign;
  let aiCalls = 0;
  const application = new DefaultSimulationApplicationService({
    persistence: new MemoryPersistence(started),
    scheduler: new CatchUpClockSchedulerAdapter(),
    scenarioPackRegistry: createScenarioPackRegistry([pack], { [pack.id]: pack.version }),
    aiOrchestrator: async (request): Promise<AIProposal> => {
      aiCalls += 1;
      return {
        role: request.role,
        authority: "proposal_only",
        provider: "test",
        modelRole: "scene-model",
        output: { npcText: "No-profile deterministic fallback." },
        contextSummary: { fieldsShared: Object.keys(request.context), hiddenStateIncluded: false },
      };
    },
  });

  const committed = await application.commit(actor, {
    campaignId: started.campaignId,
    actionId: "core.scene_turn",
    expectedVersion: 1,
    idempotencyKey: "no-profile-turn",
    confirmed: false,
    payload: { playerText: "What is ready?" },
  });

  assert.equal(committed.campaign.activeScene?.transcript[1]?.text, "No-profile deterministic fallback.");
  assert.equal(aiCalls, 1);
});

test("browser-supplied profile selectors are rejected without changing dialogue", async () => {
  const pack = richPack();
  const started = commitAction(createCampaign({
    campaignId: "cmp-scene-selector-injection",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2031-06-01T10:00:00.000Z",
  }), pack, {
    actionId: "start_scene",
    expectedVersion: 0,
    idempotencyKey: "start-selector-scene",
    confirmed: true,
    payload: { participant: "Chief Rivera", purpose: "Records review" },
  }).campaign;
  const store = new MemoryPersistence(started);
  const application = new DefaultSimulationApplicationService({
    persistence: store,
    scheduler: new CatchUpClockSchedulerAdapter(),
    scenarioPackRegistry: createScenarioPackRegistry([pack], { [pack.id]: pack.version }),
  });

  await assert.rejects(
    () => application.commit(actor, {
      campaignId: started.campaignId,
      actionId: "core.scene_turn",
      expectedVersion: 1,
      idempotencyKey: "selector-injection-turn",
      confirmed: false,
      payload: {
        playerText: "Choose a different line.",
        participant: "Browser participant",
        personKey: "chief",
        profileIndex: 1,
      },
    }),
    /participant is not declared by Speak or act/,
  );

  assert.deepEqual(store.campaign.activeScene?.transcript, []);
  assert.equal(store.campaign.stateVersion, 1);
});
