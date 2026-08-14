import assert from "node:assert/strict";
import test from "node:test";

import { createCampaign, projectForDeveloper, projectForPlayer } from "../src/kernel/index.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";

function campaignFixture() {
  const campaign = createCampaign({
    campaignId: "cmp-projection",
    pack: getScenarioPack("custom-sandbox"),
    roleId: "player",
    identity: { displayName: "Alex Morgan", pronouns: "they/them" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
  campaign.scheduledEvents.push({
    id: "scheduled-private",
    dueAt: "2030-01-01T10:00:00.000Z",
    ruleId: "private.rule",
    causeEventId: campaign.eventLog[0]!.id,
    status: "pending",
    payload: { hiddenResolution: "withhold approval" },
    fingerprint: "private.rule:cmp-projection",
  });
  campaign.actionReceipts.push({
    idempotencyKey: "receipt-private",
    requestFingerprint: "fingerprint-private",
    actionId: "start_scene",
    eventId: "event-private",
    createdIds: [],
    stateVersionAfter: 1,
    committedAt: "2030-01-01T09:05:00.000Z",
  });
  campaign.validationFailures.push("fixture validation failure");
  campaign.eventLog.push({
    id: "developer-event",
    ts: "2030-01-01T09:01:00.000Z",
    type: "diagnostic.private",
    actor: "engine",
    source: "test",
    affectedIds: [],
    payload: { diagnostic: true },
    visibility: "developer",
    causationId: campaign.eventLog[0]!.id,
    correlationId: campaign.eventLog[0]!.id,
    stateVersionBefore: 0,
    stateVersionAfter: 0,
  });
  return campaign;
}

const projectionPack = getScenarioPack("custom-sandbox");

test("player projection excludes operational and developer internals", () => {
  const campaign = campaignFixture();
  const projection = projectForPlayer(campaign, projectionPack) as unknown as Record<string, unknown>;

  assert.equal("scheduledEvents" in projection, false);
  assert.equal("actionReceipts" in projection, false);
  assert.equal("validationFailures" in projection, false);
  assert.equal("migrations" in projection, false);
  assert.equal("eventLog" in projection, false);
  assert.deepEqual(
    (projection.timeline as Array<{ id: string }>).map((event) => event.id),
    [campaign.eventLog[0]!.id],
  );
});

test("player projection is detached from authoritative state", () => {
  const campaign = campaignFixture();
  const projection = projectForPlayer(campaign, projectionPack);
  projection.records.messages[0]!.subject = "Mutated in the browser";

  assert.equal(campaign.records.messages[0]!.subject, "Initial operating brief");
});

test("developer snapshot exposes diagnostics but never hidden GM values", () => {
  const snapshot = projectForDeveloper(
    campaignFixture(),
    getScenarioPack("custom-sandbox"),
    { persistence: { adapter: "Test store", level: "active", status: "active", checkedAt: "2030-01-01T00:00:00.000Z" } },
    { storage: "Separate server table", includedInPlayerAPI: false },
  );

  assert.equal(snapshot.actionReceipts.length, 1);
  assert.equal(snapshot.scheduledEvents.length, 1);
  assert.equal(snapshot.validationFailures.length, 1);
  assert.equal(JSON.stringify(snapshot).includes("npcMotives"), false);
  assert.equal("hiddenGMState" in snapshot, false);
});
