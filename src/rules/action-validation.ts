import { authorityRules, isVisibleRecord } from "./authority.ts";
import { prerequisiteRuleRegistry } from "../registries/prerequisites.ts";
import type { ActionValidationContext } from "./types.ts";

export type ActionValidationCode =
  | "CONFIRMATION_REQUIRED"
  | "REQUIRED_FIELD_MISSING"
  | "NOT_AUTHORIZED"
  | "LIVE_SCENE_REQUIRED"
  | "LIVE_SCENE_FORBIDDEN"
  | "SERVER_FIELD_FORBIDDEN"
  | "CLIENT_FIELD_FORBIDDEN"
  | "REFERENCE_NOT_VISIBLE"
  | "PREREQUISITE_FAILED";

export class ActionValidationError extends Error {
  readonly code: ActionValidationCode;

  constructor(code: ActionValidationCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function validateActionCommand({ campaign, role, definition, request }: ActionValidationContext): void {
  if (definition.explicitConfirmation && request.confirmed !== true) {
    throw new ActionValidationError("CONFIRMATION_REQUIRED", `${definition.label} requires explicit confirmation`);
  }
  for (const field of definition.serverGeneratedFields) {
    if (field in request.payload && !request.trustedServerFields?.includes(field)) {
      throw new ActionValidationError("SERVER_FIELD_FORBIDDEN", `${field} may only be supplied by the server orchestration layer`);
    }
  }
  const allowedPayloadFields = new Set([
    ...definition.clientWritableFields,
    ...definition.serverGeneratedFields,
    "causationId",
    "correlationId",
  ]);
  for (const field of Object.keys(request.payload)) {
    if (!allowedPayloadFields.has(field)) {
      throw new ActionValidationError("CLIENT_FIELD_FORBIDDEN", `${field} is not declared by ${definition.label}`);
    }
  }
  for (const field of definition.visibleRecordFields) {
    const value = request.payload[field];
    if (typeof value === "string" && value.trim() && !isVisibleRecord(campaign, value.trim())) {
      throw new ActionValidationError("REFERENCE_NOT_VISIBLE", `${field} does not refer to a player-visible record`);
    }
  }
  for (const field of definition.requiredFields) {
    const value = request.payload[field];
    if (value === undefined || value === null || (typeof value === "string" && !value.trim())) {
      throw new ActionValidationError("REQUIRED_FIELD_MISSING", `${field} is required`);
    }
  }
  if (definition.liveSceneRequirement === "required" && !campaign.activeScene) {
    throw new ActionValidationError("LIVE_SCENE_REQUIRED", `${definition.label} requires an active scene`);
  }
  if (definition.liveSceneRequirement === "forbidden" && campaign.activeScene) {
    throw new ActionValidationError("LIVE_SCENE_FORBIDDEN", `${definition.label} is unavailable until the active scene is closed`);
  }
  if (!authorityRules.evaluate(definition.authorityRuleId, { campaign, role, payload: request.payload })) {
    throw new ActionValidationError("NOT_AUTHORIZED", `${role.title} is not authorized to ${definition.label}`);
  }
  if (!prerequisiteRuleRegistry.evaluate(definition.prerequisiteRuleIds, { campaign, payload: request.payload })) {
    throw new ActionValidationError(
      "PREREQUISITE_FAILED",
      `${definition.label} has an unmet prerequisite`,
    );
  }
}
