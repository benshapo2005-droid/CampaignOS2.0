import assert from "node:assert/strict";
import test from "node:test";

import * as registry from "../src/scenario/registry.ts";
import type { ScenarioPack } from "../src/scenario/types.ts";

type TestScenarioRegistry = {
  getScenarioPack(id: string, version?: string): ScenarioPack;
};

type RegistryFactory = (
  packs: readonly ScenarioPack[],
  defaultVersions: Readonly<Record<string, string>>,
) => TestScenarioRegistry;

test("a test-local registry resolves coexisting versions and honors its explicit creation default", () => {
  const createScenarioPackRegistry = (
    registry as unknown as { createScenarioPackRegistry?: RegistryFactory }
  ).createScenarioPackRegistry;
  assert.ok(createScenarioPackRegistry, "registry must expose a test-local construction seam");

  const navyJag010 = structuredClone(registry.getScenarioPack("navy-jag-career", "0.1.0"));
  const navyJag020 = { ...structuredClone(navyJag010), version: "0.2.0" };
  const localRegistry = createScenarioPackRegistry(
    [navyJag020, navyJag010],
    { "navy-jag-career": "0.1.0" },
  );

  assert.equal(localRegistry.getScenarioPack("navy-jag-career").version, "0.1.0");
  assert.equal(localRegistry.getScenarioPack("navy-jag-career", "0.2.0").version, "0.2.0");
});

test("a test-local registry fails closed when an installed pack lacks the requested version", () => {
  const createScenarioPackRegistry = (
    registry as unknown as { createScenarioPackRegistry?: RegistryFactory }
  ).createScenarioPackRegistry;
  assert.ok(createScenarioPackRegistry, "registry must expose a test-local construction seam");

  const navyJag010 = structuredClone(registry.getScenarioPack("navy-jag-career", "0.1.0"));
  const localRegistry = createScenarioPackRegistry(
    [navyJag010],
    { "navy-jag-career": "0.1.0" },
  );

  assert.throws(
    () => localRegistry.getScenarioPack("navy-jag-career", "0.2.0"),
    (error: unknown) =>
      error instanceof registry.ScenarioPackVersionUnavailableError &&
      error.code === "SCENARIO_PACK_VERSION_UNAVAILABLE" &&
      /navy-jag-career@0\.2\.0/.test(error.message),
  );
});

test("installed pack defaults remain pinned to their current versions", () => {
  assert.equal(registry.getScenarioPack("navy-jag-career").version, "0.1.0");
  assert.equal(registry.getScenarioPack("congressional-office").version, "0.1.0");
  assert.equal(registry.getScenarioPack("diplomatic-crisis").version, "0.1.0");
  assert.equal(registry.getScenarioPack("custom-sandbox").version, "0.1.0");
});
