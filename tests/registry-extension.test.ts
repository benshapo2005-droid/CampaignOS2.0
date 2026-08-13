import assert from "node:assert/strict";
import test from "node:test";

import { commitAction, createCampaign } from "../src/kernel/index.ts";
import * as actionDefinitions from "../src/registries/action-handlers.ts";
import { ActionValidationError } from "../src/rules/action-validation.ts";
import { getScenarioPack, ScenarioPackVersionUnavailableError } from "../src/scenario/registry.ts";

test("scenario pack lookup can require an exact installed version", () => {
  assert.equal(getScenarioPack("navy-jag-career", "0.1.0").version, "0.1.0");
  assert.throws(() => getScenarioPack("navy-jag-career", "99.0.0"), (error: unknown) =>
    error instanceof ScenarioPackVersionUnavailableError &&
    error.code === "SCENARIO_PACK_VERSION_UNAVAILABLE" &&
    /navy-jag-career@99\.0\.0/.test(error.message)
  );
});

function campaignFixture() {
  const pack = getScenarioPack("congressional-office");
  return createCampaign({
    campaignId: "cmp-registry-extension",
    pack,
    roleId: pack.roles[0]!.id,
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
}

test("a generic handler registry owns both execution and canonical event metadata", () => {
  const registry = (
    actionDefinitions as unknown as {
      actionHandlerRegistry?: {
        resolve(id: string): { execute?: unknown; eventType: string };
      };
    }
  ).actionHandlerRegistry;

  assert.ok(registry, "actionHandlerRegistry must be exported from the canonical action boundary");
  const handler = registry.resolve("sendMessage");
  assert.equal(typeof handler.execute, "function");
  assert.equal(handler.eventType, "message.sent");
});

test("a declared prerequisite is enforced before any state mutation", () => {
  const pack = structuredClone(getScenarioPack("congressional-office"));
  const action = pack.actions.find((candidate) => candidate.id === "send_outreach")!;
  action.prerequisiteRules = ["recordExists:record-that-does-not-exist"];
  const campaign = campaignFixture();

  assert.throws(
    () =>
      commitAction(campaign, pack, {
        actionId: "send_outreach",
        expectedVersion: 0,
        idempotencyKey: "prerequisite-registry-1",
        confirmed: true,
        payload: { subject: "Status", body: "Please advise." },
      }),
    (error: unknown) =>
      error instanceof ActionValidationError && error.code === "PREREQUISITE_FAILED",
  );
  assert.equal(campaign.stateVersion, 0);
  assert.equal(campaign.records.messages.filter((message) => message.direction === "sent").length, 0);
});

test("an unknown validator id fails closed before domain execution", () => {
  const pack = structuredClone(getScenarioPack("congressional-office"));
  const action = pack.actions.find((candidate) => candidate.id === "send_outreach")!;
  action.validator = "unregistered-validator";

  assert.throws(
    () =>
      commitAction(campaignFixture(), pack, {
        actionId: "send_outreach",
        expectedVersion: 0,
        idempotencyKey: "validator-registry-1",
        confirmed: true,
        payload: { subject: "Status", body: "Please advise." },
      }),
    /No action validator is registered/,
  );
});
