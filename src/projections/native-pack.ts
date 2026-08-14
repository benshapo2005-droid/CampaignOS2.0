import { listActionDeclarations, resolveActionDefinition } from "../registries/actions.ts";
import { getPreparationDescriptor } from "../registries/preparation.ts";
import type { ScenarioPack } from "../scenario/types.ts";

export type NativeActionCatalogItem = {
  id: string;
  label: string;
  category: string;
  kind: string;
  commitActionId: string | null;
  consequential: boolean;
  requiredFields: string[];
  clientWritableFields: string[];
  explicitConfirmation: boolean;
  timeCostMinutes: number;
  liveSceneRequirement: "required" | "forbidden" | "either";
};

export type NativeScenarioPack = {
  id: string;
  name: string;
  version: string;
  family: string;
  isDefault: boolean;
  description?: string;
  modules: Array<{ id: string; label: string; renderer: string }>;
  actions: NativeActionCatalogItem[];
};

export function projectPackForNativeClient(
  pack: ScenarioPack,
  isDefault: boolean,
): NativeScenarioPack {
  const actions: NativeActionCatalogItem[] = listActionDeclarations(pack).map((declaration) => {
    const action = resolveActionDefinition(pack, declaration.id);
    const preparation = getPreparationDescriptor(pack, declaration.id);
    const commitAction = preparation.commitActionId
      ? resolveActionDefinition(pack, preparation.commitActionId)
      : action;
    return {
      id: action.id,
      label: action.label,
      category: action.category,
      kind: preparation.kind,
      commitActionId: preparation.commitActionId,
      consequential: commitAction.consequential,
      requiredFields: structuredClone(preparation.requiredFields),
      clientWritableFields: structuredClone(commitAction.clientWritableFields),
      explicitConfirmation: preparation.explicitConfirmation,
      timeCostMinutes: commitAction.timeCostMinutes,
      liveSceneRequirement: commitAction.liveSceneRequirement,
    };
  });
  actions.push({
    id: "core.advance_time",
    label: "Advance simulation time",
    category: "commit",
    kind: "clock",
    commitActionId: null,
    consequential: true,
    requiredFields: ["minutes"],
    clientWritableFields: ["minutes"],
    explicitConfirmation: true,
    timeCostMinutes: 0,
    liveSceneRequirement: "forbidden",
  });
  return {
    id: pack.id,
    name: pack.name,
    version: pack.version,
    family: pack.family,
    isDefault,
    ...(pack.description ? { description: pack.description } : {}),
    modules: pack.modules
      .filter((module) => module.renderer !== "director")
      .map(({ id, label, renderer }) => ({ id, label, renderer })),
    actions,
  };
}
