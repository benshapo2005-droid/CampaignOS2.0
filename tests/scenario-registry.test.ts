import assert from "node:assert/strict";
import test from "node:test";

import * as registry from "../src/scenario/registry.ts";
import type { ScenarioPack } from "../src/scenario/types.ts";

type TestScenarioRegistry = {
  scenarioPacks: ScenarioPack[];
  defaultVersions: Readonly<Record<string, string>>;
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

  assert.deepEqual(localRegistry.scenarioPacks.map((pack) => pack.version), ["0.2.0", "0.1.0"]);
  assert.deepEqual({ ...localRegistry.defaultVersions }, { "navy-jag-career": "0.1.0" });
  assert.equal(localRegistry.getScenarioPack("navy-jag-career").version, "0.1.0");
  assert.equal(localRegistry.getScenarioPack("navy-jag-career", "0.2.0").version, "0.2.0");
});

test("a registry rejects duplicate pack identities regardless of install order", () => {
  const navyJag010 = structuredClone(registry.getScenarioPack("navy-jag-career", "0.1.0"));

  assert.throws(
    () => registry.createScenarioPackRegistry(
      [navyJag010, structuredClone(navyJag010)],
      { "navy-jag-career": "0.1.0" },
    ),
    /Duplicate Scenario Pack identity: navy-jag-career@0\.1\.0/,
  );
});

test("a registry requires one installed explicit default for every pack ID", () => {
  const navyJag010 = structuredClone(registry.getScenarioPack("navy-jag-career", "0.1.0"));
  const sandbox010 = structuredClone(registry.getScenarioPack("custom-sandbox", "0.1.0"));

  assert.throws(
    () => registry.createScenarioPackRegistry(
      [navyJag010, sandbox010],
      { "navy-jag-career": "0.1.0" },
    ),
    /No default Scenario Pack version is configured: custom-sandbox/,
  );
  assert.throws(
    () => registry.createScenarioPackRegistry(
      [navyJag010],
      { "navy-jag-career": "0.2.0" },
    ),
    /Scenario Pack default version is not installed: navy-jag-career@0\.2\.0/,
  );
});

test("a registry rejects default metadata for an unknown pack ID", () => {
  const navyJag010 = structuredClone(registry.getScenarioPack("navy-jag-career", "0.1.0"));

  assert.throws(
    () => registry.createScenarioPackRegistry(
      [navyJag010],
      { "navy-jag-career": "0.1.0", "unknown-pack": "0.1.0" },
    ),
    /Default Scenario Pack ID is not installed: unknown-pack/,
  );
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
