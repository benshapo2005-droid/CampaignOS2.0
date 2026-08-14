import type { CampaignState } from "../kernel/types.ts";
import { validateCanonicalEvent } from "./event.ts";
import {
  isIsoDate,
  issue,
  requireArray,
  requireBoolean,
  requireEnum,
  requireNumber,
  requireRecord,
  requireString,
  result,
  StructuredValidationError,
  type ValidationIssue,
  type ValidationResult,
} from "./validation.ts";

export function validateCampaignState(value: unknown): ValidationResult<CampaignState> {
  const issues: ValidationIssue[] = [];
  if (!requireRecord(value, "campaign", issues)) return { ok: false, issues };
  validateClock(value.clock, issues);
  requireNumber(value.engineSchemaVersion, "engineSchemaVersion", issues);
  requireString(value.campaignId, "campaignId", issues);
  if (value.seedIdScope !== undefined) requireString(value.seedIdScope, "seedIdScope", issues);
  requireString(value.title, "title", issues);
  requireString(value.scenarioPackId, "scenarioPackId", issues);
  requireString(value.scenarioPackVersion, "scenarioPackVersion", issues);
  requireNumber(value.stateVersion, "stateVersion", issues);
  validatePlayer(value.player, issues);
  validateNavigation(value.navigation, issues);
  validateRecords(value.records, issues);
  validateKnowledge(value.knowledge, issues);
  requireRecord(value.relationships, "relationships", issues);
  validateDependencies(value.dependencies, issues);
  validateScheduled(value.scheduledEvents, issues);
  validateEvents(value.eventLog, issues);
  validateReceipts(value.actionReceipts, issues);
  if (value.activeScene !== null) validateScene(value.activeScene, issues);
  validateSettings(value.settings, issues);
  validateMigrations(value.migrations, issues);
  if (requireArray(value.validationFailures, "validationFailures", issues)) {
    value.validationFailures.forEach((item, index) => requireString(item, `validationFailures.${index}`, issues));
  }
  return result<CampaignState>(value, issues);
}

export function assertValidCampaign(value: unknown): CampaignState {
  const validation = validateCampaignState(value);
  if (!validation.ok) throw new StructuredValidationError(validation.issues);
  return validation.value;
}

function validateClock(value: unknown, issues: ValidationIssue[]) {
  if (!requireRecord(value, "clock", issues)) return;
  requireIso(value.ts, "clock.ts", issues);
  requireString(value.timezone, "clock.timezone", issues);
  requireString(value.location, "clock.location", issues);
  requireEnum(value.mode, ["SCENE", "WORKDAY", "WEEK", "TRANSITION"] as const, "clock.mode", issues);
  requireIso(value.lastEvaluationAt, "clock.lastEvaluationAt", issues);
}

function validatePlayer(value: unknown, issues: ValidationIssue[]) {
  if (!requireRecord(value, "player", issues)) return;
  for (const key of ["displayName", "pronouns", "roleId", "roleTitle", "organization"] as const) {
    requireString(value[key], `player.${key}`, issues);
  }
}

function validateNavigation(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "navigation", issues)) return;
  value.forEach((item, index) => {
    if (!requireRecord(item, `navigation.${index}`, issues)) return;
    for (const key of ["id", "label", "renderer"] as const) requireString(item[key], `navigation.${index}.${key}`, issues);
  });
}

function validateRecords(value: unknown, issues: ValidationIssue[]) {
  if (!requireRecord(value, "records", issues)) return;
  validateMessages(value.messages, issues);
  validateTasks(value.tasks, issues);
  validateCalendar(value.calendar, issues);
  validatePeople(value.people, issues);
  validateMatters(value.matters, issues);
  validateDocuments(value.documents, issues);
  validateInteractions(value.interactions, issues);
}

function validateMessages(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "records.messages", issues)) return;
  value.forEach((item, index) => {
    const path = `records.messages.${index}`;
    if (!requireRecord(item, path, issues)) return;
    for (const key of ["id", "from", "to", "subject", "body"] as const) requireString(item[key], `${path}.${key}`, issues);
    requireEnum(item.direction, ["received", "sent"] as const, `${path}.direction`, issues);
    requireIso(item.ts, `${path}.ts`, issues);
    requireBoolean(item.immutable, `${path}.immutable`, issues);
    requireEnum(item.status, ["received", "sent"] as const, `${path}.status`, issues);
  });
}

function validateTasks(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "records.tasks", issues)) return;
  value.forEach((item, index) => {
    const path = `records.tasks.${index}`;
    if (!requireRecord(item, path, issues)) return;
    for (const key of ["id", "title", "owner", "source"] as const) requireString(item[key], `${path}.${key}`, issues);
    requireNullableIso(item.dueAt, `${path}.dueAt`, issues);
    requireEnum(item.status, ["open", "blocked", "completed"] as const, `${path}.status`, issues);
    requireNullableString(item.blocker, `${path}.blocker`, issues);
  });
}

function validateCalendar(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "records.calendar", issues)) return;
  value.forEach((item, index) => {
    const path = `records.calendar.${index}`;
    if (!requireRecord(item, path, issues)) return;
    for (const key of ["id", "title", "location"] as const) requireString(item[key], `${path}.${key}`, issues);
    requireIso(item.startAt, `${path}.startAt`, issues);
    requireIso(item.endAt, `${path}.endAt`, issues);
    requireEnum(item.status, ["scheduled", "completed", "cancelled"] as const, `${path}.status`, issues);
  });
}

function validatePeople(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "records.people", issues)) return;
  value.forEach((item, index) => {
    const path = `records.people.${index}`;
    if (!requireRecord(item, path, issues)) return;
    for (const key of ["id", "name", "role", "organization"] as const) requireString(item[key], `${path}.${key}`, issues);
    requireNullableIso(item.lastInteractionAt, `${path}.lastInteractionAt`, issues);
    validateStringArray(item.relationshipEvidence, `${path}.relationshipEvidence`, issues);
  });
}

function validateMatters(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "records.matters", issues)) return;
  value.forEach((item, index) => {
    const path = `records.matters.${index}`;
    if (!requireRecord(item, path, issues)) return;
    for (const key of ["id", "title", "type", "summary"] as const) requireString(item[key], `${path}.${key}`, issues);
    requireEnum(item.status, ["active", "paused", "closed"] as const, `${path}.status`, issues);
    validateStringArray(item.linkedIds, `${path}.linkedIds`, issues);
  });
}

function validateDocuments(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "records.documents", issues)) return;
  value.forEach((item, index) => {
    const path = `records.documents.${index}`;
    if (!requireRecord(item, path, issues)) return;
    for (const key of ["id", "title", "kind", "body", "provenance"] as const) requireString(item[key], `${path}.${key}`, issues);
    requireEnum(item.status, ["draft", "final", "submitted"] as const, `${path}.status`, issues);
    requireNumber(item.version, `${path}.version`, issues);
    requireIso(item.createdAt, `${path}.createdAt`, issues);
  });
}

function validateInteractions(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "records.interactions", issues)) return;
  value.forEach((item, index) => {
    const path = `records.interactions.${index}`;
    if (!requireRecord(item, path, issues)) return;
    requireString(item.id, `${path}.id`, issues);
    validateStringArray(item.participants, `${path}.participants`, issues);
    requireString(item.purpose, `${path}.purpose`, issues);
    requireIso(item.startedAt, `${path}.startedAt`, issues);
    requireIso(item.endedAt, `${path}.endedAt`, issues);
    requireNumber(item.elapsedMinutes, `${path}.elapsedMinutes`, issues);
    requireString(item.summary, `${path}.summary`, issues);
    for (const key of ["factsLearned", "commitments", "relationshipSignals", "followUpIds"] as const) {
      validateStringArray(item[key], `${path}.${key}`, issues);
    }
  });
}

function validateKnowledge(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "knowledge", issues)) return;
  value.forEach((item, index) => {
    const path = `knowledge.${index}`;
    if (!requireRecord(item, path, issues)) return;
    requireString(item.id, `${path}.id`, issues);
    requireEnum(item.classification, ["FACT", "REPORTED", "RUMOR", "INFERENCE", "RESTRICTED", "UNKNOWN"] as const, `${path}.classification`, issues);
    requireString(item.statement, `${path}.statement`, issues);
    requireString(item.provenance, `${path}.provenance`, issues);
  });
}

function validateDependencies(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "dependencies", issues)) return;
  value.forEach((item, index) => {
    const path = `dependencies.${index}`;
    if (!requireRecord(item, path, issues)) return;
    requireString(item.id, `${path}.id`, issues);
    requireEnum(item.type, ["information_request", "delegated_work", "review", "approval", "rsvp", "callback", "external_decision"] as const, `${path}.type`, issues);
    requireString(item.title, `${path}.title`, issues);
    requireString(item.requestedFrom, `${path}.requestedFrom`, issues);
    requireIso(item.createdAt, `${path}.createdAt`, issues);
    requireNullableIso(item.dueAt, `${path}.dueAt`, issues);
    requireEnum(item.status, ["pending", "resolved", "cancelled"] as const, `${path}.status`, issues);
    requireNullableIso(item.resolvedAt, `${path}.resolvedAt`, issues);
    requireString(item.sourceEventId, `${path}.sourceEventId`, issues);
  });
}

function validateScheduled(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "scheduledEvents", issues)) return;
  value.forEach((item, index) => {
    const path = `scheduledEvents.${index}`;
    if (!requireRecord(item, path, issues)) return;
    requireString(item.id, `${path}.id`, issues);
    requireIso(item.dueAt, `${path}.dueAt`, issues);
    requireString(item.ruleId, `${path}.ruleId`, issues);
    requireString(item.causeEventId, `${path}.causeEventId`, issues);
    requireEnum(item.status, ["pending", "processed", "cancelled"] as const, `${path}.status`, issues);
    requireRecord(item.payload, `${path}.payload`, issues);
    requireString(item.fingerprint, `${path}.fingerprint`, issues);
  });
}

function validateEvents(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "eventLog", issues)) return;
  value.forEach((item, index) => {
    const validation = validateCanonicalEvent(item, `eventLog.${index}`);
    if (!validation.ok) issues.push(...validation.issues);
  });
}

function validateReceipts(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "actionReceipts", issues)) return;
  value.forEach((item, index) => {
    const path = `actionReceipts.${index}`;
    if (!requireRecord(item, path, issues)) return;
    for (const key of ["idempotencyKey", "requestFingerprint", "actionId", "eventId"] as const) requireString(item[key], `${path}.${key}`, issues);
    validateStringArray(item.createdIds, `${path}.createdIds`, issues);
    requireNumber(item.stateVersionAfter, `${path}.stateVersionAfter`, issues);
    requireIso(item.committedAt, `${path}.committedAt`, issues);
  });
}

function validateScene(value: unknown, issues: ValidationIssue[]) {
  if (!requireRecord(value, "activeScene", issues)) return;
  requireString(value.id, "activeScene.id", issues);
  validateStringArray(value.participantIds, "activeScene.participantIds", issues);
  validateStringArray(value.participants, "activeScene.participants", issues);
  requireString(value.purpose, "activeScene.purpose", issues);
  requireString(value.location, "activeScene.location", issues);
  requireIso(value.startedAt, "activeScene.startedAt", issues);
  if (requireArray(value.transcript, "activeScene.transcript", issues)) {
    value.transcript.forEach((item, index) => {
      const path = `activeScene.transcript.${index}`;
      if (!requireRecord(item, path, issues)) return;
      requireString(item.id, `${path}.id`, issues);
      requireEnum(item.speaker, ["player", "npc", "environment"] as const, `${path}.speaker`, issues);
      requireString(item.text, `${path}.text`, issues);
      requireIso(item.ts, `${path}.ts`, issues);
    });
  }
}

function validateSettings(value: unknown, issues: ValidationIssue[]) {
  if (!requireRecord(value, "settings", issues)) return;
  requireEnum(value.realism, ["strict", "balanced", "cinematic"] as const, "settings.realism", issues);
  requireEnum(value.directorMode, ["quiet", "active", "intense"] as const, "settings.directorMode", issues);
  requireEnum(value.worldAutonomy, ["reactive", "contextual", "active"] as const, "settings.worldAutonomy", issues);
  requireEnum(value.timeGranularity, ["scene", "workday", "week", "transition"] as const, "settings.timeGranularity", issues);
}

function validateMigrations(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "migrations", issues)) return;
  value.forEach((item, index) => {
    const path = `migrations.${index}`;
    if (!requireRecord(item, path, issues)) return;
    requireString(item.id, `${path}.id`, issues);
    requireNumber(item.fromVersion, `${path}.fromVersion`, issues);
    requireNumber(item.toVersion, `${path}.toVersion`, issues);
    requireIso(item.appliedAt, `${path}.appliedAt`, issues);
  });
}

function requireIso(value: unknown, path: string, issues: ValidationIssue[]) {
  if (!isIsoDate(value)) issues.push(issue(path, "invalid_datetime", `${path} must be an ISO-8601 timestamp`));
}

function requireNullableIso(value: unknown, path: string, issues: ValidationIssue[]) {
  if (value !== null) requireIso(value, path, issues);
}

function requireNullableString(value: unknown, path: string, issues: ValidationIssue[]) {
  if (value !== null) requireString(value, path, issues);
}

function validateStringArray(value: unknown, path: string, issues: ValidationIssue[]) {
  if (!requireArray(value, path, issues)) return;
  value.forEach((item, index) => requireString(item, `${path}.${index}`, issues));
}
