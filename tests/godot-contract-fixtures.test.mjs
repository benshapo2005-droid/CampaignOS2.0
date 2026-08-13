import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const fixture = async (name) => JSON.parse(await readFile(new URL(`../clients/godot/tests/fixtures/${name}`, import.meta.url), "utf8"));

test("Godot fixtures use API v1 envelopes and role-safe projections", async () => {
  const list = await fixture("campaign-list-success.json");
  const opened = await fixture("campaign-open-success.json");
  assert.equal(list.apiVersion, "1");
  assert.equal(opened.apiVersion, "1");
  assert.ok(list.requestId && opened.requestId);
  assert.equal(list.data.campaigns[0].scenarioPackVersion, "0.1.0");
  assert.equal(opened.data.campaign.stateVersion, 3);
  for (const forbidden of ["scheduledEvents", "eventLog", "actionReceipts", "hiddenGMState", "npcMotives", "privateClocks", "futurePlans"]) {
    assert.equal(Object.hasOwn(opened.data.campaign, forbidden), false, `fixture leaks ${forbidden}`);
  }
});

test("Godot conflict fixture requires authoritative refresh", async () => {
  const conflict = await fixture("state-conflict-error.json");
  assert.deepEqual(conflict.error, {
    code: "STATE_CONFLICT",
    message: "Expected state version does not match current version 4",
    latestVersion: 4,
  });
});
