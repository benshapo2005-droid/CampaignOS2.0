import type { ScenarioPack, ScenarioPackDefaultVersions } from "../scenario/types.ts";

export type LegacyScenarioPack = ScenarioPack & { isDefault: boolean };

export function projectPackForLegacyClient(pack: ScenarioPack, isDefault: boolean): LegacyScenarioPack {
  return {
    id: pack.id,
    name: pack.name,
    version: pack.version,
    family: pack.family,
    ...(pack.description ? { description: pack.description } : {}),
    roles: structuredClone(pack.roles),
    modules: structuredClone(pack.modules),
    actions: structuredClone(pack.actions),
    isDefault,
    seed: {
      ...(pack.seed.clock ? { clock: structuredClone(pack.seed.clock) } : {}),
    },
  };
}

export function projectPackCatalogForLegacyClient(
  packs: readonly ScenarioPack[],
  defaultVersions: ScenarioPackDefaultVersions,
): LegacyScenarioPack[] {
  return packs.map((pack) =>
    projectPackForLegacyClient(pack, defaultVersions[pack.id] === pack.version)
  );
}
