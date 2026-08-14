import assert from "node:assert/strict";
import test from "node:test";

import {
  creationScenarioPacks,
  findScenarioPack,
  scenarioPackKey,
  type ClientScenarioPack,
} from "../src/client/scenario-catalog.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";

function twoVersionCatalog(): ClientScenarioPack[] {
  const defaultPack = structuredClone(getScenarioPack("custom-sandbox")) as ClientScenarioPack;
  defaultPack.version = "0.1.0";
  defaultPack.isDefault = true;
  const newerPack = structuredClone(defaultPack);
  newerPack.version = "0.2.0";
  newerPack.isDefault = false;
  return [newerPack, defaultPack];
}

test("client catalog uses the configured default version while exact lookup remains exact", () => {
  const catalog = twoVersionCatalog();

  assert.equal(findScenarioPack(catalog, "custom-sandbox").version, "0.1.0");
  assert.equal(findScenarioPack(catalog, "custom-sandbox", "0.2.0").version, "0.2.0");
});

test("creation catalog shows only configured defaults while full-catalog keys remain versioned", () => {
  const catalog = twoVersionCatalog();

  assert.deepEqual(
    creationScenarioPacks(catalog).map((pack) => scenarioPackKey(pack)),
    ["custom-sandbox@0.1.0"],
  );
  assert.deepEqual(
    catalog.map(scenarioPackKey),
    ["custom-sandbox@0.2.0", "custom-sandbox@0.1.0"],
  );
});

test("client catalog fails closed when a known pack has no configured default", () => {
  const catalog = twoVersionCatalog().map((pack) => ({ ...pack, isDefault: false }));

  assert.throws(
    () => findScenarioPack(catalog, "custom-sandbox"),
    /default version is not available to this client: custom-sandbox/,
  );
});
