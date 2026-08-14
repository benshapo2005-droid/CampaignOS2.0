import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CatchUpClockSchedulerAdapter } from "../src/adapters/clock-scheduler.ts";
import { MemoryPersistenceAdapter } from "../src/adapters/memory-persistence.ts";
import type { AuthenticatedActor } from "../src/adapters/authentication.ts";
import { DefaultSimulationApplicationService } from "../src/application/simulation-service.ts";
import {
  commitAction,
  createCampaign,
  exportCampaign,
  importCampaign,
  projectForPlayer,
} from "../src/kernel/index.ts";
import { projectPackCatalogForLegacyClient } from "../src/projections/legacy-pack.ts";
import { projectPackForNativeClient } from "../src/projections/native-pack.ts";
import {
  getScenarioPack,
  scenarioPacks,
} from "../src/scenario/registry.ts";
import type { CampaignState } from "../src/kernel/types.ts";
import type { ScenarioPack } from "../src/scenario/types.ts";

const START = "2031-06-01T10:15:00.000Z";
const actor: AuthenticatedActor = {
  id: "integration-owner",
  email: "integration-owner@simulation-os.invalid",
  displayName: "Integration Owner",
  source: "local_preview",
  platformAccountId: null,
  identityEvidence: [{ kind: "local_preview", value: "integration-owner", source: "local_preview" }],
};

function objectiveRichPack(): ScenarioPack {
  const pack = structuredClone(getScenarioPack("custom-sandbox", "0.1.0"));
  pack.id = "synthetic-first-pr-integration";
  pack.name = "Synthetic First PR Integration";
  pack.description = "Synthetic rich content used to verify first-PR boundaries.";
  pack.seed = {
    clock: { ts: START, timezone: "UTC", location: "Integration room" },
    messages: [{
      key: "private_message",
      direction: "received",
      from: "Chief Rivera",
      to: "Alex Morgan",
      subject: "Initial record",
      body: "Declared initial content.",
      tsOffsetMinutes: -15,
    }],
    tasks: [{
      key: "private_task",
      title: "Review the record",
      owner: "Alex Morgan",
      source: "private_message",
      status: "open",
      blocker: "private_dependency",
    }],
    calendar: [{
      key: "private_calendar",
      title: "Review meeting",
      startOffsetMinutes: 30,
      endOffsetMinutes: 60,
      location: "Integration room",
    }],
    people: [{
      key: "private_person",
      name: "Chief Rivera",
      role: "Operations chief",
      organization: "Synthetic Office",
      relationshipEvidence: ["Assigned supervisor."],
    }],
    matters: [{
      key: "private_matter",
      title: "Initial matter",
      type: "matter",
      summary: "Declared matter content.",
      linkedRecords: ["private_message", "private_task", "private_calendar", "private_person"],
    }],
    documents: [{
      key: "private_document",
      title: "Initial document",
      kind: "reference",
      body: "Declared document content.",
      provenance: "private_message",
    }],
    knowledge: [{
      key: "private_knowledge",
      classification: "RESTRICTED",
      statement: "RESTRICTED FUTURE KNOWLEDGE",
      provenance: "private_message",
    }],
    relationships: [{ person: "private_person", evidence: ["Assigned supervisor."] }],
    dependencies: [{
      key: "private_dependency",
      type: "information_request",
      title: "Private response",
      requestedFrom: "private_person",
      dueOffsetMinutes: 60,
    }],
    scheduledConsequences: [{
      key: "private_schedule",
      dueOffsetMinutes: 90,
      ruleId: "scenario.dependency_response",
      dependency: "private_dependency",
      message: {
        from: "Chief Rivera",
        to: "Alex Morgan",
        subject: "Scheduled private subject",
        body: "SCHEDULED FUTURE PAYLOAD",
      },
    }],
    sceneProfiles: [{ person: "private_person", responses: ["FUTURE SCENE RESPONSE"] }],
  };
  pack.objectives = [{
    id: "private_objective",
    title: "Review the record",
    description: "Complete the declared review.",
    playerHint: "Complete the review task.",
    order: 10,
    dependsOn: [],
    allOf: [{ kind: "record_status", recordType: "task", record: "private_task", status: "completed" }],
  }];
  return pack;
}

test("every installed pack creates, opens, and advances through the shared application boundary", async () => {
  const cases = [
    ["navy-jag-career", "junior-jag"],
    ["congressional-office", "legislative-staffer"],
    ["diplomatic-crisis", "desk-officer"],
    ["custom-sandbox", "player"],
  ] as const;

  assert.deepEqual(
    scenarioPacks.map(({ id, version }) => ({ id, version })).toSorted((left, right) => left.id.localeCompare(right.id)),
    cases.map(([id]) => ({ id, version: "0.1.0" })).toSorted((left, right) => left.id.localeCompare(right.id)),
  );

  for (const [packId, roleId] of cases) {
    const campaignId = `cmp-compat-${packId}`;
    const service = new DefaultSimulationApplicationService({
      persistence: new MemoryPersistenceAdapter({ ownerIdFactory: () => "owner-integration" }),
      scheduler: new CatchUpClockSchedulerAdapter(),
      campaignIdFactory: () => campaignId,
    });
    const created = await service.createCampaign(actor, {
      packId,
      roleId,
      displayName: "Alex Morgan",
      startAt: START,
    });
    const opened = await service.openCampaign(actor, campaignId);
    const advanced = await service.advanceTime(actor, {
      campaignId,
      expectedVersion: opened.stateVersion,
      minutes: 5,
      idempotencyKey: `advance-${packId}`,
    });

    assert.equal(created.scenarioPackId, packId);
    assert.equal(created.scenarioPackVersion, "0.1.0");
    assert.deepEqual(opened, created);
    assert.equal(advanced.campaign.stateVersion, 1);
    assert.equal(advanced.campaign.clock.ts, "2031-06-01T10:20:00.000Z");
  }
});

test("the Navy JAG 0.1 local-demo fixture round trips without mutation or version migration", () => {
  const fixture = JSON.parse(readFileSync(
    new URL("../fixtures/local-demo/navy-jag.json", import.meta.url),
    "utf8",
  )) as {
    fixtureVersion: number;
    campaignId: string;
    create: {
      packId: string;
      roleId: string;
      displayName: string;
      pronouns: string;
      startAt: string;
      title: string;
      location: string;
      briefing: string;
    };
  };
  const fixtureBefore = structuredClone(fixture);
  const navy010 = getScenarioPack("navy-jag-career", "0.1.0");
  const navy020 = { ...structuredClone(navy010), version: "0.2.0" };
  const original = createCampaign({
    campaignId: fixture.campaignId,
    pack: navy010,
    roleId: fixture.create.roleId,
    identity: { displayName: fixture.create.displayName, pronouns: fixture.create.pronouns },
    startAt: fixture.create.startAt,
    title: fixture.create.title,
    initialConditions: { location: fixture.create.location, briefing: fixture.create.briefing },
  });
  const originalBefore = structuredClone(original);
  const serialized = exportCampaign(original);

  assert.throws(
    () => importCampaign(serialized, { campaignId: fixture.campaignId, availablePacks: [navy020] }),
    /navy-jag-career@0\.1\.0/,
  );
  const restored = importCampaign(serialized, {
    campaignId: fixture.campaignId,
    availablePacks: [navy020, navy010],
  });

  assert.equal(fixture.fixtureVersion, 1);
  assert.equal(fixture.create.packId, "navy-jag-career");
  assert.deepEqual(fixture, fixtureBefore);
  assert.deepEqual(original, originalBefore);
  assert.deepEqual(restored, original);
  assert.equal(restored.engineSchemaVersion, 1);
  assert.equal(restored.scenarioPackVersion, "0.1.0");
});

test("rich seed identity, links, scheduled IDs, and fingerprints are campaign deterministic", () => {
  const pack = objectiveRichPack();
  const packBefore = structuredClone(pack);
  const create = (campaignId: string) => createCampaign({
    campaignId,
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: START,
  });
  const first = create("cmp-rich-deterministic");
  const replay = create("cmp-rich-deterministic");
  const other = create("cmp-rich-other");

  assert.deepEqual(replay, first);
  assert.deepEqual(pack, packBefore);

  const firstIds = scopedIdentifiers(first);
  const replayIds = scopedIdentifiers(replay);
  const otherIds = scopedIdentifiers(other);
  assert.deepEqual(replayIds, firstIds);
  assert.deepEqual(Object.keys(otherIds), Object.keys(firstIds));
  for (const key of Object.keys(firstIds) as Array<keyof typeof firstIds>) {
    assert.notEqual(otherIds[key], firstIds[key], `${key} must be scoped to the campaign`);
  }
  assert.equal(first.scheduledEvents[0]!.fingerprint, replay.scheduledEvents[0]!.fingerprint);
  assert.notEqual(first.scheduledEvents[0]!.fingerprint, other.scheduledEvents[0]!.fingerprint);

  for (const campaign of [first, other]) assertRichCrossLinks(campaign);
  assert.deepEqual(declaredContent(other), declaredContent(first));
});

test("native and legacy catalogs omit objective and rich server-only contracts", () => {
  const pack = objectiveRichPack();
  const native = projectPackForNativeClient(pack, true);
  const [legacy] = projectPackCatalogForLegacyClient([pack], { [pack.id]: pack.version });

  assert.deepEqual(
    Object.keys(native).toSorted(),
    ["id", "name", "version", "family", "description", "modules", "actions", "isDefault"].toSorted(),
  );
  assert.deepEqual(
    Object.keys(legacy!).toSorted(),
    ["id", "name", "version", "family", "description", "roles", "modules", "actions", "isDefault", "seed"].toSorted(),
  );
  assert.equal(legacy!.isDefault, true);
  assert.equal(native.isDefault, true);
  assert.deepEqual(legacy!.seed, { clock: pack.seed.clock });
  assert.equal(native.id, pack.id);
  assert.equal(legacy!.id, pack.id);
  assert.ok(native.actions.length > 0);
  assert.deepEqual(legacy!.actions, pack.actions);

  for (const [surface, value] of [["native", native], ["legacy", legacy]] as const) {
    const serialized = JSON.stringify(value);
    for (const forbidden of [
      "objectives",
      "allOf",
      "dependsOn",
      "private_message",
      "private_task",
      "private_person",
      "private_dependency",
      "private_schedule",
      "sceneProfiles",
      "scheduledConsequences",
      "FUTURE SCENE RESPONSE",
      "SCHEDULED FUTURE PAYLOAD",
    ]) {
      assert.equal(serialized.includes(forbidden), false, `${surface} catalog leaks ${forbidden}`);
    }
  }
});

test("future scenario content enters the player projection only after an ordinary visible commit", () => {
  const pack = objectiveRichPack();
  const campaign = createCampaign({
    campaignId: "cmp-projection-gate",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: START,
  });
  const before = JSON.stringify(projectForPlayer(campaign, pack));

  for (const forbidden of [
    "FUTURE SCENE RESPONSE",
    "SCHEDULED FUTURE PAYLOAD",
    "RESTRICTED FUTURE KNOWLEDGE",
    "scenario.dependency_response",
    "private_schedule",
    "record_status",
    "private_task",
    "allOf",
    "dependsOn",
  ]) {
    assert.equal(before.includes(forbidden), false, `player projection leaks ${forbidden}`);
  }
  for (const field of ["scheduledEvents", "actionReceipts", "seedIdScope"]) {
    assert.equal(field in projectForPlayer(campaign, pack), false, `player projection leaks ${field}`);
  }

  const started = commitAction(campaign, pack, {
    actionId: "start_scene",
    expectedVersion: 0,
    idempotencyKey: "start-projection-gate-scene",
    confirmed: true,
    payload: { participant: "Chief Rivera", purpose: "Projection boundary review" },
  }).campaign;
  const committed = commitAction(started, pack, {
    actionId: "core.scene_turn",
    expectedVersion: 1,
    idempotencyKey: "commit-projection-gate-response",
    confirmed: false,
    trustedServerFields: ["npcText"],
    payload: { playerText: "What is the response?", npcText: "FUTURE SCENE RESPONSE" },
  }).campaign;
  const after = projectForPlayer(committed, pack);

  assert.equal(after.activeScene?.transcript[1]?.text, "FUTURE SCENE RESPONSE");
  assert.equal(JSON.stringify(after).includes("SCHEDULED FUTURE PAYLOAD"), false);
  assert.equal(JSON.stringify(after).includes("RESTRICTED FUTURE KNOWLEDGE"), false);
});

function scopedIdentifiers(campaign: CampaignState) {
  return {
    campaign: campaign.campaignId,
    seedScope: campaign.seedIdScope!,
    message: campaign.records.messages[0]!.id,
    task: campaign.records.tasks[0]!.id,
    calendar: campaign.records.calendar[0]!.id,
    person: campaign.records.people[0]!.id,
    matter: campaign.records.matters[0]!.id,
    document: campaign.records.documents[0]!.id,
    knowledge: campaign.knowledge[0]!.id,
    dependency: campaign.dependencies[0]!.id,
    scheduled: campaign.scheduledEvents[0]!.id,
    createdEvent: campaign.eventLog[0]!.id,
  };
}

function assertRichCrossLinks(campaign: CampaignState) {
  const ids = scopedIdentifiers(campaign);
  assert.equal(campaign.records.tasks[0]!.source, ids.message);
  assert.equal(campaign.records.tasks[0]!.blocker, ids.dependency);
  assert.deepEqual(campaign.records.matters[0]!.linkedIds, [ids.message, ids.task, ids.calendar, ids.person]);
  assert.equal(campaign.records.documents[0]!.provenance, ids.message);
  assert.equal(campaign.knowledge[0]!.provenance, ids.message);
  assert.deepEqual(Object.keys(campaign.relationships), [ids.person]);
  assert.equal(campaign.dependencies[0]!.requestedFrom, ids.person);
  assert.equal(campaign.dependencies[0]!.sourceEventId, ids.createdEvent);
  assert.equal(campaign.scheduledEvents[0]!.causeEventId, ids.createdEvent);
  assert.equal(campaign.scheduledEvents[0]!.payload.dependencyId, ids.dependency);
}

function declaredContent(campaign: CampaignState) {
  return {
    message: campaign.records.messages.map(({ direction, from, to, subject, body, immutable, status }) => ({
      direction, from, to, subject, body, immutable, status,
    })),
    task: campaign.records.tasks.map(({ title, owner, status }) => ({ title, owner, status })),
    calendar: campaign.records.calendar.map(({ title, location, status }) => ({ title, location, status })),
    people: campaign.records.people.map(({ name, role, organization, relationshipEvidence }) => ({
      name, role, organization, relationshipEvidence,
    })),
    matter: campaign.records.matters.map(({ title, type, status, summary }) => ({ title, type, status, summary })),
    document: campaign.records.documents.map(({ title, kind, status, version, body }) => ({
      title, kind, status, version, body,
    })),
    knowledge: campaign.knowledge.map(({ classification, statement }) => ({ classification, statement })),
    dependency: campaign.dependencies.map(({ type, title, status }) => ({ type, title, status })),
    scheduled: campaign.scheduledEvents.map(({ dueAt, ruleId, status, payload }) => ({
      dueAt,
      ruleId,
      status,
      message: { from: payload.from, to: payload.to, subject: payload.subject, body: payload.body },
    })),
  };
}
