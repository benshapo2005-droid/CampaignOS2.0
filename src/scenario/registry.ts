import congressionalOffice from "../../scenarios/congressional-office.json" with { type: "json" };
import customSandbox from "../../scenarios/custom-sandbox.json" with { type: "json" };
import diplomaticCrisis from "../../scenarios/diplomatic-crisis.json" with { type: "json" };
import navyJagCareer from "../../scenarios/navy-jag-career.json" with { type: "json" };
import type {
  ScenarioPack,
  ScenarioPackDefaultVersions,
  ScenarioPackRegistry,
} from "./types.ts";
import { assertValidScenarioPack, validateScenarioPackDeep } from "../schemas/scenario-pack.ts";

const installedScenarioPacks = [
  navyJagCareer,
  congressionalOffice,
  diplomaticCrisis,
  customSandbox,
] as unknown[];

export const scenarioPackDefaultVersions: ScenarioPackDefaultVersions = {
  "navy-jag-career": "0.1.0",
  "congressional-office": "0.1.0",
  "diplomatic-crisis": "0.1.0",
  "custom-sandbox": "0.1.0",
};

export class ScenarioPackVersionUnavailableError extends Error {
  readonly code = "SCENARIO_PACK_VERSION_UNAVAILABLE";
}

export function createScenarioPackRegistry(
  rawPacks: readonly unknown[],
  defaultVersions: ScenarioPackDefaultVersions,
): ScenarioPackRegistry {
  const scenarioPacks = rawPacks.map(assertValidScenarioPack);

  return {
    scenarioPacks,
    getScenarioPack(id: string, version?: string): ScenarioPack {
      if (!scenarioPacks.some((candidate) => candidate.id === id)) {
        throw new Error(`Unknown Scenario Pack: ${id}`);
      }
      const requestedVersion = version ?? defaultVersions[id];
      if (requestedVersion === undefined) {
        throw new Error(`No default Scenario Pack version is configured: ${id}`);
      }
      const pack = scenarioPacks.find(
        (candidate) => candidate.id === id && candidate.version === requestedVersion,
      );
      if (!pack) {
        throw new ScenarioPackVersionUnavailableError(
          `Scenario Pack version is not installed: ${id}@${requestedVersion}`,
        );
      }
      return pack;
    },
  };
}

const scenarioPackRegistry = createScenarioPackRegistry(
  installedScenarioPacks,
  scenarioPackDefaultVersions,
);

export const scenarioPacks = scenarioPackRegistry.scenarioPacks;

export function getScenarioPack(id: string, version?: string): ScenarioPack {
  return scenarioPackRegistry.getScenarioPack(id, version);
}

export function validateScenarioPack(pack: ScenarioPack): string[] {
  const validation = validateScenarioPackDeep(pack);
  return validation.ok ? [] : validation.issues.map((item) => `${item.path}: ${item.message}`);
}
