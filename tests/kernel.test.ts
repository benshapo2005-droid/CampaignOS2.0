import assert from "node:assert/strict";
import test from "node:test";

import {
  IdempotencyConflictError,
  StateConflictError,
  advanceAndCatchUp,
  commitAction,
  createCampaign,
  exportCampaign,
  importCampaign,
} from "../src/kernel/index.ts";
import { getScenarioPack, scenarioPacks } from "../src/scenario/registry.ts";

const identity = {
  displayName: "Alex Morgan",
  pronouns: "they/them",
};

test("loads four structurally distinct packs without changing the kernel contract", () => {
  assert.equal(scenarioPacks.length, 4);

  const navy = createCampaign({
    campaignId: "cmp-navy",
    pack: getScenarioPack("navy-jag-career"),
    roleId: "junior-jag",
    identity,
  });
  const congress = createCampaign({
    campaignId: "cmp-congress",
    pack: getScenarioPack("congressional-office"),
    roleId: "legislative-staffer",
    identity,
  });
  const sandbox = createCampaign({
    campaignId: "cmp-sandbox",
    pack: getScenarioPack("custom-sandbox"),
    roleId: "player",
    identity,
  });

  assert.deepEqual(
    navy.navigation.map((module) => module.label).slice(0, 4),
    ["Home", "Inbox", "Work", "Matters"],
  );
  assert.deepEqual(
    congress.navigation.map((module) => module.label).slice(0, 4),
    ["Home", "Inbox", "Assignments", "Issue Portfolio"],
  );
  assert.deepEqual(
    sandbox.navigation.map((module) => module.label),
    ["Home", "People", "Time", "World", "Timeline", "Director"],
  );
});

test("exact consequential retry returns the original receipt without a second mutation", () => {
  const initial = createCampaign({
    campaignId: "cmp-idempotent",
    pack: getScenarioPack("navy-jag-career"),
    roleId: "junior-jag",
    identity,
  });
  const request = {
    actionId: "send_message",
    expectedVersion: initial.stateVersion,
    idempotencyKey: "send-001",
    confirmed: true,
    payload: { subject: "Availability", body: "I can join at 1400." },
  };

  const first = commitAction(initial, getScenarioPack(initial.scenarioPackId), request);
  const replay = commitAction(first.campaign, getScenarioPack(initial.scenarioPackId), request);

  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  assert.equal(replay.campaign.stateVersion, first.campaign.stateVersion);
  assert.equal(replay.campaign.eventLog.length, first.campaign.eventLog.length);
  assert.equal(replay.campaign.records.messages.length, first.campaign.records.messages.length);
  assert.equal(replay.campaign.scheduledEvents.length, 1);
  assert.equal(replay.campaign.dependencies.length, 1);
});

test("reusing an idempotency key with changed payload is rejected", () => {
  const initial = createCampaign({
    campaignId: "cmp-idempotency-conflict",
    pack: getScenarioPack("navy-jag-career"),
    roleId: "junior-jag",
    identity,
  });
  const first = commitAction(initial, getScenarioPack(initial.scenarioPackId), {
    actionId: "send_message",
    expectedVersion: 0,
    idempotencyKey: "send-002",
    confirmed: true,
    payload: { subject: "One", body: "First body" },
  });

  assert.throws(
    () =>
      commitAction(first.campaign, getScenarioPack(initial.scenarioPackId), {
        actionId: "send_message",
        expectedVersion: 0,
        idempotencyKey: "send-002",
        confirmed: true,
        payload: { subject: "Two", body: "Changed body" },
      }),
    IdempotencyConflictError,
  );
});

test("a stale prepared action conflicts while reversible input remains outside authoritative state", () => {
  const initial = createCampaign({
    campaignId: "cmp-state-conflict",
    pack: getScenarioPack("congressional-office"),
    roleId: "legislative-staffer",
    identity,
  });
  const first = commitAction(initial, getScenarioPack(initial.scenarioPackId), {
    actionId: "send_outreach",
    expectedVersion: 0,
    idempotencyKey: "outreach-001",
    confirmed: true,
    payload: { subject: "Briefing request", body: "Please send available times." },
  });

  assert.throws(
    () =>
      commitAction(first.campaign, getScenarioPack(initial.scenarioPackId), {
        actionId: "send_outreach",
        expectedVersion: 0,
        idempotencyKey: "outreach-002",
        confirmed: true,
        payload: { subject: "Separate request", body: "Draft remains client-side." },
      }),
    StateConflictError,
  );
});

test("catch-up processes a scheduled dependency exactly once", () => {
  const initial = createCampaign({
    campaignId: "cmp-catchup",
    pack: getScenarioPack("navy-jag-career"),
    roleId: "junior-jag",
    identity,
  });
  const sent = commitAction(initial, getScenarioPack(initial.scenarioPackId), {
    actionId: "send_message",
    expectedVersion: 0,
    idempotencyKey: "send-003",
    confirmed: true,
    payload: { subject: "Record request", body: "Please provide the file." },
  });

  const caughtUp = advanceAndCatchUp(sent.campaign, 180, "advance-001");
  const repeated = advanceAndCatchUp(caughtUp.campaign, 0, "advance-002");

  assert.equal(caughtUp.campaign.scheduledEvents[0]?.status, "processed");
  assert.equal(caughtUp.campaign.dependencies[0]?.status, "resolved");
  assert.equal(
    caughtUp.campaign.records.messages.filter((message) => message.direction === "received").length,
    2,
  );
  assert.equal(repeated.campaign.records.messages.length, caughtUp.campaign.records.messages.length);
  assert.equal(new Set(repeated.campaign.eventLog.map((event) => event.id)).size, repeated.campaign.eventLog.length);
});

test("action-driven clock advancement processes due dependencies with catch-up semantics", () => {
  const initial = createCampaign({
    campaignId: "cmp-action-catchup",
    pack: getScenarioPack("navy-jag-career"),
    roleId: "junior-jag",
    identity,
    startAt: "2030-01-01T09:00:00.000Z",
  });
  initial.dependencies.push({
    id: "dependency-due-during-action",
    type: "information_request",
    title: "Due record request",
    requestedFrom: "Records Office",
    createdAt: "2030-01-01T08:00:00.000Z",
    dueAt: "2030-01-01T09:05:00.000Z",
    status: "pending",
    resolvedAt: null,
    sourceEventId: "evt-original-request",
  });
  initial.scheduledEvents.push({
    id: "scheduled-due-during-action",
    dueAt: "2030-01-01T09:05:00.000Z",
    ruleId: "generic.dependency_due",
    causeEventId: "evt-original-request",
    status: "pending",
    payload: { dependencyId: "dependency-due-during-action", title: "Due record request" },
    fingerprint: "generic.dependency_due:dependency-due-during-action",
  });

  const committed = commitAction(initial, getScenarioPack(initial.scenarioPackId), {
    actionId: "send_message",
    expectedVersion: 0,
    idempotencyKey: "action-crosses-due-time",
    confirmed: true,
    payload: { subject: "Status", body: "Ten minutes of authoritative work." },
  });

  assert.equal(committed.campaign.clock.ts, "2030-01-01T09:10:00.000Z");
  assert.equal(committed.campaign.scheduledEvents[0]?.status, "processed");
  assert.equal(committed.campaign.dependencies[0]?.status, "resolved");
  assert.equal(committed.campaign.dependencies[0]?.resolvedAt, "2030-01-01T09:10:00.000Z");
  assert.equal(
    committed.campaign.eventLog.filter((event) => event.type === "dependency.resolved").length,
    1,
  );

  const replay = commitAction(committed.campaign, getScenarioPack(initial.scenarioPackId), {
    actionId: "send_message",
    expectedVersion: 0,
    idempotencyKey: "action-crosses-due-time",
    confirmed: true,
    payload: { subject: "Status", body: "Ten minutes of authoritative work." },
  });
  assert.equal(replay.replayed, true);
  assert.equal(
    replay.campaign.eventLog.filter((event) => event.type === "dependency.resolved").length,
    1,
  );
});

test("campaign export and import round trip preserves versioned authoritative state", () => {
  const original = createCampaign({
    campaignId: "cmp-export",
    pack: getScenarioPack("diplomatic-crisis"),
    roleId: "desk-officer",
    identity,
  });
  const serialized = exportCampaign(original);
  const restored = importCampaign(serialized, {
    campaignId: "cmp-imported",
    availablePacks: scenarioPacks,
  });

  assert.equal(restored.engineSchemaVersion, 1);
  assert.equal(restored.campaignId, "cmp-imported");
  assert.equal(restored.scenarioPackId, original.scenarioPackId);
  assert.equal(restored.scenarioPackVersion, original.scenarioPackVersion);
  assert.equal(restored.stateVersion, original.stateVersion);
  assert.deepEqual(restored.eventLog, original.eventLog);
});

test("campaign import selects an installed pack by its exact version", () => {
  const navyJag010 = structuredClone(getScenarioPack("navy-jag-career", "0.1.0"));
  const navyJag020 = { ...structuredClone(navyJag010), version: "0.2.0" };
  const original = createCampaign({
    campaignId: "cmp-versioned-import",
    pack: navyJag020,
    roleId: "junior-jag",
    identity,
  });

  const restored = importCampaign(exportCampaign(original), {
    campaignId: "cmp-versioned-import-restored",
    availablePacks: [navyJag010, navyJag020],
  });

  assert.equal(restored.scenarioPackId, "navy-jag-career");
  assert.equal(restored.scenarioPackVersion, "0.2.0");
});
