import congressionalOffice from "../../scenarios/congressional-office.json" with { type: "json" };
import customSandbox from "../../scenarios/custom-sandbox.json" with { type: "json" };
import diplomaticCrisis from "../../scenarios/diplomatic-crisis.json" with { type: "json" };
import navyJagCareer from "../../scenarios/navy-jag-career.json" with { type: "json" };
import type { ScenarioPack } from "./types.ts";
import { assertValidScenarioPack, validateScenarioPackDeep } from "../schemas/scenario-pack.ts";

const rawScenarioPacks = [
  navyJagCareer,
  congressionalOffice,
  diplomaticCrisis,
  customSandbox,
] as unknown[];

export const scenarioPacks: ScenarioPack[] = rawScenarioPacks.map(assertValidScenarioPack);

export class ScenarioPackVersionUnavailableError extends Error {
  readonly code = "SCENARIO_PACK_VERSION_UNAVAILABLE";
}

export function getScenarioPack(id: string, version?: string): ScenarioPack {
  const pack = scenarioPacks.find((candidate) => candidate.id === id);
  if (!pack) throw new Error(`Unknown Scenario Pack: ${id}`);
  if (version !== undefined && pack.version !== version) {
    throw new ScenarioPackVersionUnavailableError(`Scenario Pack version is not installed: ${id}@${version}`);
  }
  return pack;
}

export function validateScenarioPack(pack: ScenarioPack): string[] {
  const validation = validateScenarioPackDeep(pack);
  return validation.ok ? [] : validation.issues.map((item) => `${item.path}: ${item.message}`);
}
