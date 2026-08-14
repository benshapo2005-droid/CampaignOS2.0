import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createCampaign, exportCampaign, importCampaign } from "../src/kernel/index.ts";
import { validateCampaignState } from "../src/schemas/campaign.ts";
import { validateScenarioPackDeep } from "../src/schemas/scenario-pack.ts";
import { getScenarioPack, scenarioPacks } from "../src/scenario/registry.ts";

function campaignFixture() {
  return createCampaign({
    campaignId: "cmp-validation",
    pack: getScenarioPack("custom-sandbox"),
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
}

test("campaign validator reports the exact nested path for an invalid clock", () => {
  const invalid = structuredClone(campaignFixture()) as unknown as Record<string, unknown>;
  (invalid.clock as Record<string, unknown>).ts = "not-a-date";

  const result = validateCampaignState(invalid);

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.deepEqual(result.issues[0], {
    path: "clock.ts",
    code: "invalid_datetime",
    message: "clock.ts must be an ISO-8601 timestamp",
  });
});

test("campaign validator rejects a malformed nested received record", () => {
  const invalid = structuredClone(campaignFixture()) as unknown as Record<string, unknown>;
  const records = invalid.records as Record<string, unknown[]>;
  (records.messages[0] as Record<string, unknown>).immutable = "yes";

  const result = validateCampaignState(invalid);

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.issues.some((issue) => issue.path === "records.messages.0.immutable"));
});

test("campaign validator rejects an empty import-stable seed identity scope", () => {
  const invalid = structuredClone(campaignFixture()) as unknown as Record<string, unknown>;
  invalid.seedIdScope = " ";

  const result = validateCampaignState(invalid);

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.issues.some((issue) => issue.path === "seedIdScope" && issue.code === "invalid_string"));
});

test("Scenario Pack validator reports invalid action and renderer declarations", () => {
  const pack = structuredClone(getScenarioPack("custom-sandbox"));
  pack.actions[0] = { ...pack.actions[0]!, id: "Invalid Action", requiredFields: [""] };
  pack.modules[0] = { ...pack.modules[0]!, renderer: "" };

  const result = validateScenarioPackDeep(pack);

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.issues.some((issue) => issue.path === "actions.0.id"));
  assert.ok(result.issues.some((issue) => issue.path === "actions.0.requiredFields.0"));
  assert.ok(result.issues.some((issue) => issue.path === "modules.0.renderer"));
});

test("import validates migrated campaign state before returning it", () => {
  const bundle = JSON.parse(exportCampaign(campaignFixture())) as Record<string, unknown>;
  const campaign = bundle.campaign as Record<string, unknown>;
  const records = campaign.records as Record<string, unknown[]>;
  (records.messages[0] as Record<string, unknown>).immutable = "yes";

  assert.throws(
    () => importCampaign(JSON.stringify(bundle), { campaignId: "cmp-import-invalid", availablePacks: scenarioPacks }),
    /records\.messages\.0\.immutable/,
  );
});

test("all installed Scenario Packs pass deep validation", () => {
  for (const pack of scenarioPacks) {
    assert.deepEqual(validateScenarioPackDeep(pack), { ok: true, value: pack, issues: [] });
  }
});

test("checked-in schema-1 campaign fixture remains importable", () => {
  const serialized = readFileSync(new URL("./fixtures/campaign-schema-1.json", import.meta.url), "utf8");
  const restored = importCampaign(serialized, {
    campaignId: "cmp-schema-1-restored",
    availablePacks: scenarioPacks,
  });

  assert.equal(restored.engineSchemaVersion, 1);
  assert.equal(restored.campaignId, "cmp-schema-1-restored");
  assert.equal(restored.eventLog[0]?.id, "event-fixture");
});
