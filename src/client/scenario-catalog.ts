import type { ScenarioPack } from "../scenario/types.ts";

export type ClientScenarioPack = ScenarioPack & { isDefault: boolean };

export function findScenarioPack(
  scenarioPacks: ClientScenarioPack[],
  id: string,
  version?: string,
): ClientScenarioPack {
  const candidates = scenarioPacks.filter((candidate) => candidate.id === id);
  if (version !== undefined) {
    const exact = candidates.find((candidate) => candidate.version === version);
    if (!exact) throw new Error(`Scenario Pack is not available to this client: ${id}@${version}`);
    return exact;
  }
  if (!candidates.length) throw new Error(`Scenario Pack is not available to this client: ${id}`);
  const defaults = candidates.filter((candidate) => candidate.isDefault);
  if (defaults.length !== 1) {
    throw new Error(`Scenario Pack default version is not available to this client: ${id}`);
  }
  return defaults[0]!;
}
