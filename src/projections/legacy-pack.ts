import type { ScenarioPack } from "../scenario/types.ts";

export function projectPackForLegacyClient(pack: ScenarioPack): ScenarioPack {
  return {
    id: pack.id,
    name: pack.name,
    version: pack.version,
    family: pack.family,
    ...(pack.description ? { description: pack.description } : {}),
    roles: structuredClone(pack.roles),
    modules: structuredClone(pack.modules),
    actions: structuredClone(pack.actions),
    seed: {
      ...(pack.seed.clock ? { clock: structuredClone(pack.seed.clock) } : {}),
    },
  };
}
