import assert from "node:assert/strict";
import test from "node:test";

import {
  commitAction,
  createCampaign,
  exportCampaign,
  importCampaign,
  projectForPlayer,
} from "../src/kernel/index.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";
import type { ScenarioPack } from "../src/scenario/types.ts";

function objectivePack(): ScenarioPack {
  const pack = structuredClone(getScenarioPack("custom-sandbox"));
  pack.id = "synthetic-objective-progress";
  pack.name = "Synthetic Objective Progress";
  pack.version = "2.4.0";
  pack.seed = {
    clock: { ts: "2030-01-01T09:00:00.000Z", timezone: "UTC", location: "Objective room" },
    messages: [{ key: "brief", direction: "received", from: "Director", to: "Alex Morgan", subject: "Brief", body: "Complete the work." }],
    tasks: [{ key: "review_seed", title: "Review", owner: "Alex Morgan", source: "brief", status: "open" }],
    calendar: [{ key: "hearing", title: "Hearing", startOffsetMinutes: 60, endOffsetMinutes: 120, location: "Room 1", status: "scheduled" }],
    people: [{ key: "director_seed", name: "Director", role: "Supervisor", organization: "Synthetic Office" }],
    matters: [{ key: "case", title: "Case", type: "matter", status: "active", summary: "Synthetic matter", linkedRecords: ["brief"] }],
    documents: [{ key: "memo", title: "Memo", kind: "brief", status: "draft", body: "Draft", provenance: "brief" }],
    dependencies: [{ key: "approval_seed", type: "approval", title: "Approval", requestedFrom: "director_seed", status: "pending" }],
  };
  pack.objectives = [
    {
      id: "finish-records",
      title: "Finish the record",
      description: "Bring every tracked record to its target state.",
      playerHint: "Finish the task, hearing, matter, and memo.",
      order: 10,
      allOf: [
        { kind: "record_status", recordType: "task", record: "review_seed", status: "completed" },
        { kind: "record_status", recordType: "calendar", record: "hearing", status: "cancelled" },
        { kind: "record_status", recordType: "matter", record: "case", status: "closed" },
        { kind: "record_status", recordType: "document", record: "memo", status: "submitted" },
      ],
    },
    {
      id: "meet-director",
      title: "Meet the Director",
      description: "Commit and complete a direct interaction.",
      playerHint: "Start and close a scene with the Director.",
      order: 20,
      dependsOn: ["finish-records"],
      allOf: [
        { kind: "event_committed", actionId: "start_scene" },
        { kind: "interaction_with", person: "director_seed" },
      ],
    },
    {
      id: "resolve-approval",
      title: "Resolve approval",
      description: "Resolve the authoritative approval dependency.",
      playerHint: "Wait for the approval to resolve.",
      order: 30,
      dependsOn: ["meet-director"],
      allOf: [{ kind: "dependency_status", dependency: "approval_seed", status: "resolved" }],
    },
  ];
  return pack;
}

function campaignFixture(pack = objectivePack()) {
  return createCampaign({
    campaignId: "cmp-objective-progress",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
}

test("player progress derives ordered active, locked, and completed objectives from authoritative state", () => {
  const pack = objectivePack();
  const campaign = campaignFixture(pack);

  assert.deepEqual(projectForPlayer(campaign, pack).progress, {
    status: "in_progress",
    completed: 0,
    total: 3,
    objectives: [
      { id: "finish-records", title: "Finish the record", description: "Bring every tracked record to its target state.", playerHint: "Finish the task, hearing, matter, and memo.", status: "active" },
      { id: "meet-director", title: "Meet the Director", description: "Commit and complete a direct interaction.", playerHint: "Start and close a scene with the Director.", status: "locked" },
      { id: "resolve-approval", title: "Resolve approval", description: "Resolve the authoritative approval dependency.", playerHint: "Wait for the approval to resolve.", status: "locked" },
    ],
  });

  campaign.records.tasks[0]!.status = "completed";
  campaign.records.calendar[0]!.status = "cancelled";
  campaign.records.matters[0]!.status = "closed";
  campaign.records.documents[0]!.status = "submitted";
  assert.deepEqual(projectForPlayer(campaign, pack).progress.objectives.map((objective) => objective.status), ["completed", "active", "locked"]);

  const started = commitAction(campaign, pack, {
    actionId: "start_scene",
    expectedVersion: 0,
    idempotencyKey: "objective-start-scene",
    confirmed: true,
    payload: { participant: "Director", purpose: "Approval review" },
  }).campaign;
  started.records.interactions.push({
    id: "interaction-untrusted-label",
    participants: ["Alex Morgan", "director_seed"],
    purpose: "Unrelated text",
    startedAt: started.clock.ts,
    endedAt: started.clock.ts,
    elapsedMinutes: 0,
    summary: "A seed key was supplied as text.",
    factsLearned: [], commitments: [], relationshipSignals: [], followUpIds: [],
  });
  assert.equal(projectForPlayer(started, pack).progress.objectives[1]!.status, "active");

  const closed = commitAction(started, pack, {
    actionId: "core.close_scene",
    expectedVersion: 1,
    idempotencyKey: "objective-close-scene",
    confirmed: true,
    payload: { createFollowUp: false },
  }).campaign;
  closed.records.people[0]!.lastInteractionAt = null;
  assert.deepEqual(projectForPlayer(closed, pack).progress.objectives.map((objective) => objective.status), ["completed", "completed", "active"]);

  closed.dependencies[0]!.status = "resolved";
  closed.dependencies[0]!.resolvedAt = closed.clock.ts;
  const completed = projectForPlayer(closed, pack).progress;
  assert.equal(completed.status, "complete");
  assert.equal(completed.completed, 3);
});

test("seeded lastInteractionAt satisfies interaction_with without trusting client-supplied text", () => {
  const pack = objectivePack();
  const campaign = campaignFixture(pack);
  campaign.records.tasks[0]!.status = "completed";
  campaign.records.calendar[0]!.status = "cancelled";
  campaign.records.matters[0]!.status = "closed";
  campaign.records.documents[0]!.status = "submitted";
  campaign.records.people[0]!.lastInteractionAt = campaign.clock.ts;
  campaign.eventLog.push({
    id: "evt-authoritative-start",
    ts: campaign.clock.ts,
    type: "scene.started",
    actor: campaign.player.displayName,
    source: "start_scene",
    affectedIds: [], payload: {}, visibility: "player", causationId: null,
    correlationId: "evt-authoritative-start", stateVersionBefore: 0, stateVersionAfter: 1,
  });

  assert.equal(projectForPlayer(campaign, pack).progress.objectives[1]!.status, "completed");
});

test("imported rich campaigns retain objective progress derived from seeded records", () => {
  const pack = objectivePack();
  const campaign = campaignFixture(pack);
  campaign.records.tasks[0]!.status = "completed";
  campaign.records.calendar[0]!.status = "cancelled";
  campaign.records.matters[0]!.status = "closed";
  campaign.records.documents[0]!.status = "submitted";
  campaign.records.people[0]!.lastInteractionAt = campaign.clock.ts;
  campaign.dependencies[0]!.status = "resolved";
  campaign.dependencies[0]!.resolvedAt = campaign.clock.ts;
  campaign.eventLog.push({
    id: "evt-imported-objective-start",
    ts: campaign.clock.ts,
    type: "scene.started",
    actor: campaign.player.displayName,
    source: "start_scene",
    affectedIds: [], payload: {}, visibility: "player", causationId: null,
    correlationId: "evt-imported-objective-start", stateVersionBefore: 0, stateVersionAfter: 1,
  });
  const imported = importCampaign(exportCampaign(campaign), {
    campaignId: "cmp-objective-progress-imported",
    availablePacks: [pack],
  });

  assert.deepEqual(
    projectForPlayer(imported, pack).progress.objectives.map((objective) => objective.status),
    ["completed", "completed", "completed"],
  );
});

test("player projection exposes only safe objective summaries and no objective rules", () => {
  const pack = objectivePack();
  const projection = projectForPlayer(campaignFixture(pack), pack);
  const serialized = JSON.stringify(projection);

  assert.deepEqual(Object.keys(projection.progress), ["status", "completed", "total", "objectives"]);
  assert.deepEqual(Object.keys(projection.progress.objectives[0]!), ["id", "title", "description", "playerHint", "status"]);
  for (const forbidden of ["allOf", "dependsOn", "review_seed", "approval_seed", "director_seed"]) {
    assert.equal(serialized.includes(`\"${forbidden}\"`), false, `projection leaks ${forbidden}`);
  }
});

test("packs without objectives project an empty complete progress summary", () => {
  const pack = getScenarioPack("custom-sandbox");
  const campaign = campaignFixture(pack);

  assert.deepEqual(projectForPlayer(campaign, pack).progress, {
    status: "complete",
    completed: 0,
    total: 0,
    objectives: [],
  });
});

test("player projection rejects a pack whose exact identity does not match the campaign", () => {
  const pack = objectivePack();
  const campaign = campaignFixture(pack);
  const wrongVersion = { ...pack, version: "2.4.1" };

  assert.throws(
    () => projectForPlayer(campaign, wrongVersion),
    /requires exact Scenario Pack synthetic-objective-progress@2\.4\.0/,
  );
});
