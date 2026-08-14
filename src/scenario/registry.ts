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

const configuredScenarioPackDefaultVersions: ScenarioPackDefaultVersions = {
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
  const identities = new Set<string>();
  const packIds = new Set<string>();

  for (const pack of scenarioPacks) {
    const identity = `${pack.id}\u0000${pack.version}`;
    if (identities.has(identity)) {
      throw new Error(`Duplicate Scenario Pack identity: ${pack.id}@${pack.version}`);
    }
    identities.add(identity);
    packIds.add(pack.id);
  }

  for (const id of Object.keys(defaultVersions)) {
    if (!packIds.has(id)) {
      throw new Error(`Default Scenario Pack ID is not installed: ${id}`);
    }
  }

  const validatedDefaultVersions = Object.create(null) as Record<string, string>;
  const defaultVersionById = new Map<string, string>();
  for (const id of packIds) {
    if (!Object.prototype.hasOwnProperty.call(defaultVersions, id)) {
      throw new Error(`No default Scenario Pack version is configured: ${id}`);
    }
    const version = defaultVersions[id];
    if (!scenarioPacks.some((pack) => pack.id === id && pack.version === version)) {
      throw new ScenarioPackVersionUnavailableError(
        `Scenario Pack default version is not installed: ${id}@${version}`,
      );
    }
    validatedDefaultVersions[id] = version;
    defaultVersionById.set(id, version);
  }
  Object.freeze(validatedDefaultVersions);

  return {
    scenarioPacks,
    defaultVersions: validatedDefaultVersions,
    getScenarioPack(id: string, version?: string): ScenarioPack {
      if (!scenarioPacks.some((candidate) => candidate.id === id)) {
        throw new Error(`Unknown Scenario Pack: ${id}`);
      }
      const requestedVersion = version ?? defaultVersionById.get(id);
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
  configuredScenarioPackDefaultVersions,
);

export const scenarioPacks = scenarioPackRegistry.scenarioPacks;
export const scenarioPackDefaultVersions = scenarioPackRegistry.defaultVersions;

export function getScenarioPack(id: string, version?: string): ScenarioPack {
  return scenarioPackRegistry.getScenarioPack(id, version);
}

export function validateScenarioPack(pack: ScenarioPack): string[] {
  const validation = validateScenarioPackDeep(pack);
  return validation.ok ? [] : validation.issues.map((item) => `${item.path}: ${item.message}`);
}
