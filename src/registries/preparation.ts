import type { ScenarioPack } from "../scenario/types.ts";
import { resolveActionDefinition, type PreparationKind } from "./actions.ts";

export type PreparationDescriptor = {
  actionId: string;
  commitActionId: string | null;
  label: string;
  kind: PreparationKind;
  requiredFields: string[];
  explicitConfirmation: boolean;
  aiAssistAllowed: boolean;
};

export function getPreparationDescriptor(pack: ScenarioPack, actionId: string): PreparationDescriptor {
  const action = resolveActionDefinition(pack, actionId);
  const commit = action.preparation.commitActionId
    ? resolveActionDefinition(pack, action.preparation.commitActionId)
    : null;
  const preparedAction = commit ?? action;
  return {
    actionId: action.id,
    commitActionId: action.preparation.commitActionId,
    label: action.label,
    kind: action.preparation.kind,
    requiredFields: preparedAction.requiredFields.filter(
      (field) => !preparedAction.serverGeneratedFields.includes(field),
    ),
    explicitConfirmation: commit?.explicitConfirmation ?? false,
    aiAssistAllowed: action.aiAssistAllowed,
  };
}
