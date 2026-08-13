import type { ActionCategory, ScenarioAction, ScenarioPack } from "../scenario/types.ts";
import {
  actionMetadataRegistry,
  type ActionHandlerId,
  type PreparationKind,
} from "./action-metadata.ts";

export {
  actionMetadataRegistry,
  type ActionHandlerId,
  type ConsequentialHandlerId,
  type PreparationHandlerId,
  type PreparationKind,
} from "./action-metadata.ts";

export type ResolvedActionDefinition = {
  id: string;
  label: string;
  category: ActionCategory;
  handlerId: ActionHandlerId;
  consequential: boolean;
  recordTypes: string[];
  requiredFields: string[];
  validatorId: string;
  prerequisiteRuleIds: string[];
  authorityRuleId: string | null;
  timeCostMinutes: number;
  explicitConfirmation: boolean;
  aiAssistAllowed: boolean;
  liveSceneRequirement: "required" | "forbidden" | "either";
  clientWritableFields: string[];
  serverGeneratedFields: string[];
  visibleRecordFields: string[];
  preparation: { kind: PreparationKind; commitActionId: string | null };
};

const CORE_ACTIONS: ScenarioAction[] = [
  { id: "core.create_task", label: "Create linked work", category: "commit", handler: "createTask", explicitConfirmation: true, authorityRule: "selfOrDelegableOwner" },
  { id: "core.scene_turn", label: "Speak or act", category: "live_scene", handler: "sceneTurn" },
  { id: "core.close_scene", label: "Close scene", category: "commit", handler: "closeScene", explicitConfirmation: true },
  { id: "core.schedule_event", label: "Schedule event", category: "commit", handler: "scheduleCalendar", explicitConfirmation: true },
  { id: "core.reschedule_event", label: "Reschedule event", category: "commit", handler: "rescheduleCalendar", explicitConfirmation: true },
  { id: "core.cancel_event", label: "Cancel event", category: "commit", handler: "cancelCalendar", explicitConfirmation: true },
  { id: "core.conduct_event", label: "Conduct scheduled event", category: "commit", handler: "conductCalendar", explicitConfirmation: true },
  { id: "core.request_dependency", label: "Request external work or decision", category: "commit", handler: "requestDependency", explicitConfirmation: true },
  { id: "core.cancel_dependency", label: "Cancel external request", category: "commit", handler: "cancelDependency", explicitConfirmation: true },
];

export function listActionDeclarations(pack: ScenarioPack): ScenarioAction[] {
  return structuredClone([...pack.actions, ...CORE_ACTIONS]);
}

export function getActionDeclaration(pack: ScenarioPack, actionId: string): ScenarioAction {
  const action = listActionDeclarations(pack).find((candidate) => candidate.id === actionId);
  if (!action) throw new Error(`Action ${actionId} is not available in the active Scenario Pack`);
  return structuredClone(action);
}

export function resolveActionDefinition(pack: ScenarioPack, actionId: string): ResolvedActionDefinition {
  const action = getActionDeclaration(pack, actionId);
  if (!actionMetadataRegistry.isRegistered(action.handler)) throw new Error(`No generic action handler is registered for ${action.handler}`);
  const handlerId = action.handler as ActionHandlerId;
  const defaults = actionMetadataRegistry.resolve(handlerId);
  const commitActionId = defaults.consequential ? action.id : (action.commitActionId ?? null);
  if (commitActionId && !listActionDeclarations(pack).some((candidate) => candidate.id === commitActionId)) {
    throw new Error(`Action ${action.id} refers to missing commit action ${commitActionId}`);
  }
  return {
    id: action.id,
    label: action.label,
    category: action.category,
    handlerId,
    consequential: defaults.consequential,
    recordTypes: action.recordTypes ?? [],
    requiredFields: action.requiredFields?.length ? action.requiredFields : defaults.requiredFields,
    validatorId: action.validator ?? defaults.validatorId,
    prerequisiteRuleIds: action.prerequisiteRules ?? defaults.prerequisiteRuleIds,
    authorityRuleId: action.authorityRule ?? null,
    timeCostMinutes: action.timeCostMinutes ?? defaults.timeCostMinutes,
    explicitConfirmation: action.explicitConfirmation ?? defaults.explicitConfirmation,
    aiAssistAllowed: action.aiAssistAllowed ?? !defaults.consequential,
    liveSceneRequirement: defaults.liveSceneRequirement,
    clientWritableFields: defaults.clientWritableFields,
    serverGeneratedFields: defaults.serverGeneratedFields,
    visibleRecordFields: defaults.visibleRecordFields,
    preparation: { kind: defaults.preparationKind, commitActionId },
  };
}
