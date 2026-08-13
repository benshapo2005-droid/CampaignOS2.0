import assert from "node:assert/strict";
import test from "node:test";

import { commitAction, createCampaign } from "../src/kernel/index.ts";
import { resolveActionDefinition } from "../src/registries/actions.ts";
import { ActionValidationError } from "../src/rules/action-validation.ts";
import { getScenarioPack, scenarioPacks } from "../src/scenario/registry.ts";

function campaignFixture(packId = "congressional-office") {
  const pack = getScenarioPack(packId);
  return createCampaign({
    campaignId: `cmp-action-${packId}`,
    pack,
    roleId: pack.roles[0]!.id,
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
}

test("one resolved action definition drives preparation and commit enforcement", () => {
  const definition = resolveActionDefinition(getScenarioPack("congressional-office"), "send_outreach");

  assert.equal(definition.handlerId, "sendMessage");
  assert.deepEqual(definition.requiredFields, ["subject", "body"]);
  assert.equal(definition.explicitConfirmation, true);
  assert.equal(definition.preparation.commitActionId, "send_outreach");
});

test("a direct consequential commit cannot bypass explicit confirmation", () => {
  const pack = getScenarioPack("congressional-office");
  const campaign = campaignFixture();

  assert.throws(
    () =>
      commitAction(campaign, pack, {
        actionId: "send_outreach",
        expectedVersion: 0,
        idempotencyKey: "unconfirmed-1",
        confirmed: false,
        payload: { subject: "Briefing", body: "Please advise." },
      }),
    (error: unknown) => error instanceof ActionValidationError && error.code === "CONFIRMATION_REQUIRED",
  );
});

test("required fields are enforced server-side", () => {
  const pack = getScenarioPack("congressional-office");
  const campaign = campaignFixture();

  assert.throws(
    () =>
      commitAction(campaign, pack, {
        actionId: "send_outreach",
        expectedVersion: 0,
        idempotencyKey: "missing-body-1",
        confirmed: true,
        payload: { subject: "Briefing" },
      }),
    (error: unknown) => error instanceof ActionValidationError && error.code === "REQUIRED_FIELD_MISSING",
  );
});

test("generic authority rules fail closed when the active role lacks the required tag", () => {
  const pack = structuredClone(getScenarioPack("congressional-office"));
  pack.actions.find((action) => action.id === "send_outreach")!.authorityRule =
    "hasAuthorityTag:stakeholder-outreach";
  pack.roles[0]!.authorityTags = [];
  const campaign = createCampaign({
    campaignId: "cmp-no-authority",
    pack,
    roleId: pack.roles[0]!.id,
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });

  assert.throws(
    () =>
      commitAction(campaign, pack, {
        actionId: "send_outreach",
        expectedVersion: 0,
        idempotencyKey: "authority-1",
        confirmed: true,
        payload: { subject: "Briefing", body: "Please advise." },
      }),
    (error: unknown) => error instanceof ActionValidationError && error.code === "NOT_AUTHORIZED",
  );
});

test("browser-provided server fields are rejected", () => {
  const pack = getScenarioPack("custom-sandbox");
  const started = commitAction(campaignFixture("custom-sandbox"), pack, {
    actionId: "start_scene",
    expectedVersion: 0,
    idempotencyKey: "start-scene-1",
    confirmed: true,
    payload: { participant: "Supervisor", purpose: "Review" },
  });

  assert.throws(
    () =>
      commitAction(started.campaign, pack, {
        actionId: "core.scene_turn",
        expectedVersion: 1,
        idempotencyKey: "scene-turn-1",
        confirmed: false,
        payload: { playerText: "What is the status?", npcText: "I approved it." },
      }),
    (error: unknown) => error instanceof ActionValidationError && error.code === "SERVER_FIELD_FORBIDDEN",
  );
});

test("undeclared browser payload fields are rejected before domain mutation", () => {
  const pack = getScenarioPack("congressional-office");
  const campaign = campaignFixture();

  assert.throws(
    () => commitAction(campaign, pack, {
      actionId: "send_outreach",
      expectedVersion: 0,
      idempotencyKey: "unexpected-field-1",
      confirmed: true,
      payload: { subject: "Briefing", body: "Please advise.", overwriteWorldState: true },
    }),
    (error: unknown) => error instanceof ActionValidationError && error.code === "CLIENT_FIELD_FORBIDDEN",
  );
});

test("linked record references must exist in the player-visible campaign", () => {
  const pack = getScenarioPack("custom-sandbox");
  const campaign = campaignFixture("custom-sandbox");

  assert.throws(
    () => commitAction(campaign, pack, {
      actionId: "core.create_task",
      expectedVersion: 0,
      idempotencyKey: "hidden-reference-1",
      confirmed: true,
      payload: { title: "Investigate", source: "hidden-gm-record-1" },
    }),
    (error: unknown) => error instanceof ActionValidationError && error.code === "REFERENCE_NOT_VISIBLE",
  );
});

test("every installed action resolves through the generic registry", () => {
  for (const pack of scenarioPacks) {
    for (const action of pack.actions) {
      assert.equal(resolveActionDefinition(pack, action.id).id, action.id);
    }
  }
});

test("the stable work tool resolves through the same generic action contract", () => {
  const pack = getScenarioPack("custom-sandbox");
  const definition = resolveActionDefinition(pack, "core.create_task");

  assert.equal(definition.handlerId, "createTask");
  assert.equal(definition.consequential, true);
  assert.equal(definition.explicitConfirmation, true);
  assert.deepEqual(definition.requiredFields, ["title"]);
});
