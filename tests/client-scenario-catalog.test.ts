import assert from "node:assert/strict";
import test from "node:test";

import { findScenarioPack, type ClientScenarioPack } from "../src/client/scenario-catalog.ts";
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

test("client catalog fails closed when a known pack has no configured default", () => {
  const catalog = twoVersionCatalog().map((pack) => ({ ...pack, isDefault: false }));

  assert.throws(
    () => findScenarioPack(catalog, "custom-sandbox"),
    /default version is not available to this client: custom-sandbox/,
  );
});
