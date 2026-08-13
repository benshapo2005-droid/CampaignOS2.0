import assert from "node:assert/strict";
import test from "node:test";

import { CorrespondenceService } from "../src/domain/correspondence-service.ts";
import { DocumentService } from "../src/domain/document-service.ts";
import { SceneService } from "../src/domain/scene-service.ts";
import { TaskService } from "../src/domain/task-service.ts";
import { createCampaign } from "../src/kernel/index.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";

function campaignFixture() {
  return createCampaign({
    campaignId: "cmp-domain",
    pack: getScenarioPack("custom-sandbox"),
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
}

test("correspondence service creates one immutable message and one asynchronous response request", () => {
  const campaign = campaignFixture();
  const result = new CorrespondenceService().send(
    campaign,
    {
      actionId: "send_message",
      expectedVersion: 0,
      idempotencyKey: "send-domain-1",
      confirmed: true,
      payload: { to: "Supervisor", subject: "Review", body: "Please review." },
    },
    "evt-send-domain-1",
  );

  assert.deepEqual(result.createdIds, ["message-fb66e789", "dependency-85e09695", "scheduled-516758b9"]);
  assert.equal(campaign.records.messages.at(-1)?.immutable, true);
  assert.equal(campaign.dependencies.at(-1)?.status, "pending");
  assert.equal(result.scheduledConsequences[0]?.causeEventId, "evt-send-domain-1");
  assert.equal(campaign.scheduledEvents.length, 0);
});

test("document service preserves submitted provenance and asynchronous review", () => {
  const campaign = campaignFixture();
  const result = new DocumentService().submit(
    campaign,
    {
      actionId: "send_cable",
      expectedVersion: 0,
      idempotencyKey: "submit-domain-1",
      confirmed: true,
      payload: { title: "Position cable", body: "Recommended position.", reviewer: "Supervisor" },
    },
    "evt-submit-domain-1",
  );

  assert.equal(campaign.records.documents.at(-1)?.status, "submitted");
  assert.equal(campaign.records.documents.at(-1)?.provenance, "Committed by Alex Morgan");
  assert.equal(campaign.dependencies.at(-1)?.type, "review");
  assert.equal(result.scheduledConsequences[0]?.ruleId, "generic.review_due");
});

test("scene service records player and NPC turns without writing player dialogue itself", () => {
  const campaign = campaignFixture();
  const service = new SceneService();
  service.start(campaign, {
    actionId: "start_scene",
    expectedVersion: 0,
    idempotencyKey: "start-domain-1",
    confirmed: true,
    payload: { participant: "Supervisor", purpose: "Status review" },
  });
  service.turn(campaign, {
    actionId: "core.scene_turn",
    expectedVersion: 1,
    idempotencyKey: "turn-domain-1",
    payload: { playerText: "What is the status?", npcText: "The review remains pending." },
  });

  assert.deepEqual(
    campaign.activeScene?.transcript.map(({ speaker, text }) => ({ speaker, text })),
    [
      { speaker: "player", text: "What is the status?" },
      { speaker: "npc", text: "The review remains pending." },
    ],
  );
});

test("scene closure treats unverified NPC statements as reported and records follow-up evidence", () => {
  const campaign = campaignFixture();
  const service = new SceneService();
  service.start(campaign, {
    actionId: "start_scene",
    expectedVersion: 0,
    idempotencyKey: "start-domain-2",
    confirmed: true,
    payload: { participant: "Supervisor", purpose: "Status review" },
  });
  service.turn(campaign, {
    actionId: "core.scene_turn",
    expectedVersion: 1,
    idempotencyKey: "turn-domain-2",
    payload: { playerText: "What is the status?", npcText: "The external office approved it." },
  });
  const result = service.close(campaign, {
    actionId: "core.close_scene",
    expectedVersion: 2,
    idempotencyKey: "close-domain-1",
    confirmed: true,
    payload: { createFollowUp: true, followUpTitle: "Verify external approval" },
  });

  const interaction = campaign.records.interactions.at(-1)!;
  assert.deepEqual(interaction.factsLearned, ["Counterpart stated: The external office approved it."]);
  assert.deepEqual(interaction.followUpIds, ["task-78546a4a"]);
  assert.ok(result.affectedIds.includes("interaction-d40ab5d5"));
  assert.equal(campaign.activeScene, null);
  assert.equal(campaign.records.people[0]?.lastInteractionAt, "2030-01-01T09:00:00.000Z");
});

test("task service creates generic linked work from any visible record", () => {
  const campaign = campaignFixture();
  const service = new TaskService();
  const source = campaign.records.messages[0]!.id;

  const mutation = service.create(campaign, {
    actionId: "core.create_task",
    expectedVersion: 0,
    idempotencyKey: "task-domain-1",
    confirmed: true,
    payload: {
      title: "Review received correspondence",
      source,
      dueAt: "2030-01-02T09:00:00.000Z",
    },
  });

  const task = campaign.records.tasks.at(-1)!;
  assert.equal(task.title, "Review received correspondence");
  assert.equal(task.source, source);
  assert.deepEqual(mutation.affectedIds, [task.id, source]);
});
