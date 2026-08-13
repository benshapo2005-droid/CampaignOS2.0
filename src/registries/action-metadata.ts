export type PreparationKind =
  | "message"
  | "document"
  | "task"
  | "scene"
  | "scene_close"
  | "open_action"
  | "calendar"
  | "dependency";

export type GenericActionMetadata = {
  consequential: boolean;
  requiredFields: string[];
  timeCostMinutes: number;
  explicitConfirmation: boolean;
  liveSceneRequirement: "required" | "forbidden" | "either";
  preparationKind: PreparationKind;
  clientWritableFields: string[];
  serverGeneratedFields: string[];
  visibleRecordFields: string[];
  validatorId: string;
  prerequisiteRuleIds: string[];
  eventType: string;
};

const ACTION_METADATA = {
  prepareReply: meta(false, [], 0, false, "either", "message", [], [], "preparation.reply"),
  draftDocument: meta(false, [], 0, false, "either", "document", [], [], "preparation.document"),
  routeOpenAction: meta(false, [], 0, false, "either", "open_action", [], [], "preparation.open_action"),
  sendMessage: meta(true, ["subject", "body"], 10, true, "forbidden", "message", ["to", "subject", "body"], [], "message.sent"),
  submitDocument: meta(true, ["title", "body"], 30, true, "forbidden", "document", ["title", "body", "kind", "reviewer"], [], "document.submitted"),
  createTask: meta(true, ["title"], 5, true, "either", "task", ["title", "owner", "source", "dueAt"], [], "task.created", ["source"]),
  startScene: meta(true, ["participant", "purpose"], 0, true, "forbidden", "scene", ["participant", "purpose", "location"], [], "scene.started"),
  sceneTurn: meta(true, ["playerText", "npcText"], 5, false, "required", "open_action", ["playerText"], ["npcText"], "scene.turn"),
  closeScene: meta(true, [], 10, true, "required", "scene_close", ["summary", "factsLearned", "commitments", "relationshipSignals", "followUpTitle", "createFollowUp"], [], "scene.closed"),
  scheduleCalendar: meta(true, ["title", "startAt", "endAt"], 5, true, "forbidden", "calendar", ["title", "startAt", "endAt", "location"], [], "calendar.scheduled"),
  rescheduleCalendar: meta(true, ["calendarId", "startAt", "endAt"], 5, true, "forbidden", "calendar", ["calendarId", "startAt", "endAt", "location"], [], "calendar.rescheduled", ["calendarId"]),
  cancelCalendar: meta(true, ["calendarId"], 5, true, "forbidden", "calendar", ["calendarId"], [], "calendar.cancelled", ["calendarId"]),
  conductCalendar: meta(true, ["calendarId"], 30, true, "forbidden", "calendar", ["calendarId"], [], "calendar.conducted", ["calendarId"]),
  requestDependency: meta(true, ["type", "title", "requestedFrom"], 10, true, "forbidden", "dependency", ["type", "title", "requestedFrom", "dueAt"], [], "dependency.requested"),
  cancelDependency: meta(true, ["dependencyId"], 5, true, "forbidden", "dependency", ["dependencyId"], [], "dependency.cancelled", ["dependencyId"]),
} satisfies Record<string, GenericActionMetadata>;

export type ActionHandlerId = keyof typeof ACTION_METADATA;
export type PreparationHandlerId = Extract<ActionHandlerId, "prepareReply" | "draftDocument" | "routeOpenAction">;
export type ConsequentialHandlerId = Exclude<ActionHandlerId, PreparationHandlerId>;

class ActionMetadataRegistry {
  resolve(id: string): GenericActionMetadata {
    const metadata = ACTION_METADATA[id as ActionHandlerId];
    if (!metadata) throw new Error(`No generic action handler is registered for ${id}`);
    return metadata;
  }

  isRegistered(id: string): id is ActionHandlerId {
    return id in ACTION_METADATA;
  }
}

export const actionMetadataRegistry = new ActionMetadataRegistry();

function meta(
  consequential: boolean,
  requiredFields: string[],
  timeCostMinutes: number,
  explicitConfirmation: boolean,
  liveSceneRequirement: GenericActionMetadata["liveSceneRequirement"],
  preparationKind: PreparationKind,
  clientWritableFields: string[],
  serverGeneratedFields: string[],
  eventType: string,
  visibleRecordFields: string[] = [],
): GenericActionMetadata {
  return { consequential, requiredFields, timeCostMinutes, explicitConfirmation, liveSceneRequirement, preparationKind, clientWritableFields, serverGeneratedFields, visibleRecordFields, validatorId: "default", prerequisiteRuleIds: [], eventType };
}
