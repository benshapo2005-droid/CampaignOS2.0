import type { ScenarioPack } from "../scenario/types.ts";
import { listActionDeclarations } from "../registries/actions.ts";
import { isRegisteredModuleRenderer } from "../registries/modules.ts";
import { actionMetadataRegistry } from "../registries/action-metadata.ts";
import { actionValidatorRegistry } from "../registries/action-validators.ts";
import { prerequisiteRuleRegistry } from "../registries/prerequisites.ts";
import {
  isIsoDate,
  isRecord,
  issue,
  requireArray,
  requireBoolean,
  requireEnum,
  requireNumber,
  requireRecord,
  requireString,
  result,
  type ValidationIssue,
  type ValidationResult,
} from "./validation.ts";

const ACTION_CATEGORIES = ["inspect", "prepare", "commit", "live_scene", "external_prepare"] as const;
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
const MESSAGE_DIRECTIONS = ["received", "sent"] as const;
const TASK_STATUSES = ["open", "blocked", "completed"] as const;
const CALENDAR_STATUSES = ["scheduled", "completed", "cancelled"] as const;
const MATTER_STATUSES = ["active", "paused", "closed"] as const;
const DOCUMENT_STATUSES = ["draft", "final", "submitted"] as const;
const KNOWLEDGE_CLASSIFICATIONS = ["FACT", "REPORTED", "RUMOR", "INFERENCE", "RESTRICTED", "UNKNOWN"] as const;
const DEPENDENCY_TYPES = ["information_request", "delegated_work", "review", "approval", "rsvp", "callback", "external_decision"] as const;
const DEPENDENCY_STATUSES = ["pending", "resolved", "cancelled"] as const;
const OBJECTIVE_PREDICATE_KINDS = ["record_status", "event_committed", "interaction_with", "dependency_status"] as const;
const OBJECTIVE_RECORD_TYPES = ["task", "calendar", "matter", "document"] as const;
const RECORD_STATUS_VALUES = {
  task: TASK_STATUSES,
  calendar: CALENDAR_STATUSES,
  matter: MATTER_STATUSES,
  document: DOCUMENT_STATUSES,
} as const;
const SCHEDULED_RULE_IDS = ["scenario.dependency_response"] as const;
const RECORD_SEED_KINDS = new Set(["message", "task", "calendar", "person", "matter", "document"]);
const MAX_TIMESTAMP_OFFSET_MINUTES = 144_000_000_000;

export function validateScenarioPackDeep(value: unknown): ValidationResult<ScenarioPack> {
  const issues: ValidationIssue[] = [];
  if (!requireRecord(value, "pack", issues)) return { ok: false, issues };

  validateId(value.id, "id", issues);
  requireString(value.name, "name", issues);
  requireString(value.version, "version", issues);
  requireString(value.family, "family", issues);
  if (value.description !== undefined) requireString(value.description, "description", issues);
  validateRoles(value.roles, issues);
  validateModules(value.modules, issues);
  validateActions(value.actions, issues);
  const seedNamespace = validateSeed(value.seed, issues);
  validateObjectives(value.objectives, value, seedNamespace, issues);
  validateOptionalStringArray(value.relationshipDimensions, "relationshipDimensions", issues);
  for (const key of ["recordTypes", "authorityRules", "worldRules", "migrations"] as const) {
    if (value[key] !== undefined && requireArray(value[key], key, issues)) {
      value[key].forEach((item, index) => requireRecord(item, `${key}.${index}`, issues));
    }
  }
  for (const key of ["ai", "settingsDefaults", "theme"] as const) {
    if (value[key] !== undefined) requireRecord(value[key], key, issues);
  }
  return result<ScenarioPack>(value, issues);
}

export function assertValidScenarioPack(value: unknown): ScenarioPack {
  const validation = validateScenarioPackDeep(value);
  if (!validation.ok) throw new Error(`Invalid Scenario Pack: ${validation.issues.map((item) => `${item.path}: ${item.message}`).join("; ")}`);
  return validation.value;
}

function validateRoles(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "roles", issues)) return;
  if (!value.length) issues.push(issue("roles", "min_items", "roles must contain at least one role"));
  const ids = new Set<string>();
  value.forEach((item, index) => {
    const path = `roles.${index}`;
    if (!requireRecord(item, path, issues)) return;
    if (validateId(item.id, `${path}.id`, issues) && ids.has(item.id as string)) {
      issues.push(issue(`${path}.id`, "duplicate_id", `Duplicate role id: ${item.id}`));
    }
    if (typeof item.id === "string") ids.add(item.id);
    requireString(item.title, `${path}.title`, issues);
    if (item.organization !== undefined) requireString(item.organization, `${path}.organization`, issues);
    validateOptionalStringArray(item.authorityTags, `${path}.authorityTags`, issues);
    validateOptionalStringArray(item.accessTags, `${path}.accessTags`, issues);
    validateOptionalStringArray(item.startingResponsibilities, `${path}.startingResponsibilities`, issues);
  });
}

function validateModules(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "modules", issues)) return;
  if (!value.length) issues.push(issue("modules", "min_items", "modules must contain at least one module"));
  const ids = new Set<string>();
  value.forEach((item, index) => {
    const path = `modules.${index}`;
    if (!requireRecord(item, path, issues)) return;
    if (validateId(item.id, `${path}.id`, issues) && ids.has(item.id as string)) {
      issues.push(issue(`${path}.id`, "duplicate_id", `Duplicate module id: ${item.id}`));
    }
    if (typeof item.id === "string") ids.add(item.id);
    requireString(item.label, `${path}.label`, issues);
    if (requireString(item.renderer, `${path}.renderer`, issues) && !isRegisteredModuleRenderer(item.renderer)) {
      issues.push(issue(`${path}.renderer`, "unknown_renderer", `No module renderer is registered for ${item.renderer}`));
    }
  });
}

function validateActions(value: unknown, issues: ValidationIssue[]) {
  if (!requireArray(value, "actions", issues)) return;
  if (!value.length) issues.push(issue("actions", "min_items", "actions must contain at least one action"));
  const ids = new Set<string>();
  value.forEach((item, index) => {
    const path = `actions.${index}`;
    if (!requireRecord(item, path, issues)) return;
    if (validateId(item.id, `${path}.id`, issues) && ids.has(item.id as string)) {
      issues.push(issue(`${path}.id`, "duplicate_id", `Duplicate action id: ${item.id}`));
    }
    if (typeof item.id === "string") ids.add(item.id);
    requireString(item.label, `${path}.label`, issues);
    requireEnum(item.category, ACTION_CATEGORIES, `${path}.category`, issues);
    if (requireString(item.handler, `${path}.handler`, issues) && !actionMetadataRegistry.isRegistered(item.handler)) {
      issues.push(issue(`${path}.handler`, "unknown_handler", `No action handler is registered for ${item.handler}`));
    }
    validateOptionalStringArray(item.recordTypes, `${path}.recordTypes`, issues);
    validateOptionalStringArray(item.requiredFields, `${path}.requiredFields`, issues);
    if (item.validator !== undefined && requireString(item.validator, `${path}.validator`, issues) && !actionValidatorRegistry.isRegistered(item.validator)) {
      issues.push(issue(`${path}.validator`, "unknown_validator", `No action validator is registered for ${item.validator}`));
    }
    validateOptionalStringArray(item.prerequisiteRules, `${path}.prerequisiteRules`, issues);
    if (Array.isArray(item.prerequisiteRules)) {
      item.prerequisiteRules.forEach((rule, ruleIndex) => {
        if (typeof rule === "string" && !prerequisiteRuleRegistry.isRegistered(rule)) {
          issues.push(issue(`${path}.prerequisiteRules.${ruleIndex}`, "unknown_prerequisite", `No prerequisite rule is registered for ${rule}`));
        }
      });
    }
    if (item.authorityRule !== undefined && item.authorityRule !== null) requireString(item.authorityRule, `${path}.authorityRule`, issues);
    if (item.timeCostMinutes !== undefined && item.timeCostMinutes !== null) requireNumber(item.timeCostMinutes, `${path}.timeCostMinutes`, issues);
    if (item.explicitConfirmation !== undefined) requireBoolean(item.explicitConfirmation, `${path}.explicitConfirmation`, issues);
    if (item.aiAssistAllowed !== undefined) requireBoolean(item.aiAssistAllowed, `${path}.aiAssistAllowed`, issues);
    if (item.commitActionId !== undefined && item.commitActionId !== null) requireString(item.commitActionId, `${path}.commitActionId`, issues);
  });
  const actions = value.filter(isRecord);
  actions.forEach((item, index) => {
    if (typeof item.commitActionId !== "string") return;
    const target = actions.find((candidate) => candidate.id === item.commitActionId);
    if (!target) issues.push(issue(`actions.${index}.commitActionId`, "missing_action", `Commit action ${item.commitActionId} is not declared`));
    else if (!["commit", "live_scene"].includes(String(target.category))) {
      issues.push(issue(`actions.${index}.commitActionId`, "invalid_action_link", `Commit action ${item.commitActionId} is not consequential`));
    }
    if (item.commitActionId === item.id) issues.push(issue(`actions.${index}.commitActionId`, "cyclic_action_link", "An action cannot commit to itself"));
  });
}

function validateSeed(value: unknown, issues: ValidationIssue[]): Map<string, string> {
  const namespace = new Map<string, string>();
  if (!requireRecord(value, "seed", issues)) return namespace;
  if (value.clock !== undefined && requireRecord(value.clock, "seed.clock", issues)) {
    if (value.clock.ts !== undefined && !isIsoDate(value.clock.ts)) {
      issues.push(issue("seed.clock.ts", "invalid_datetime", "seed.clock.ts must be an ISO-8601 timestamp"));
    }
    for (const key of ["timezone", "location"] as const) {
      if (value.clock[key] !== undefined) requireString(value.clock[key], `seed.clock.${key}`, issues);
    }
  }

  validateSeedMessages(value.messages, namespace, issues);
  validateSeedTasks(value.tasks, namespace, issues);
  validateSeedCalendar(value.calendar, namespace, issues);
  validateSeedPeople(value.people, namespace, issues);
  validateSeedMatters(value.matters, namespace, issues);
  validateSeedDocuments(value.documents, namespace, issues);
  validateSeedKnowledge(value.knowledge, namespace, issues);
  validateSeedDependencies(value.dependencies, namespace, issues);
  validateSeedScheduledConsequences(value.scheduledConsequences, namespace, issues);
  validateSeedRelationships(value.relationships, namespace, issues);
  validateSeedSceneProfiles(value.sceneProfiles, namespace, issues);

  validateSeedReferences(value, namespace, issues);
  return namespace;
}

function validateObjectives(
  value: unknown,
  pack: Record<string, unknown>,
  seedNamespace: Map<string, string>,
  issues: ValidationIssue[],
) {
  if (value === undefined) return;
  if (!requireArray(value, "objectives", issues)) return;
  const ids = new Map<string, number>();
  const orders = new Set<number>();

  value.forEach((item, index) => {
    const path = `objectives.${index}`;
    if (!requireRecord(item, path, issues)) return;
    if (validateId(item.id, `${path}.id`, issues)) {
      if (ids.has(item.id)) issues.push(issue(`${path}.id`, "duplicate_id", `Duplicate objective id: ${item.id}`));
      else ids.set(item.id, index);
    }
    for (const field of ["title", "description", "playerHint"] as const) {
      requireString(item[field], `${path}.${field}`, issues);
    }
    if (!Number.isSafeInteger(item.order) || (item.order as number) < 0) {
      issues.push(issue(`${path}.order`, "invalid_order", `${path}.order must be a nonnegative integer`));
    } else if (orders.has(item.order as number)) {
      issues.push(issue(`${path}.order`, "duplicate_order", `Duplicate objective order: ${item.order}`));
    } else {
      orders.add(item.order as number);
    }
    if (item.dependsOn !== undefined && requireArray(item.dependsOn, `${path}.dependsOn`, issues)) {
      item.dependsOn.forEach((dependency, dependencyIndex) =>
        requireString(dependency, `${path}.dependsOn.${dependencyIndex}`, issues));
    }
    if (requireArray(item.allOf, `${path}.allOf`, issues)) {
      if (!item.allOf.length) issues.push(issue(`${path}.allOf`, "min_items", `${path}.allOf must contain at least one predicate`));
      item.allOf.forEach((predicate, predicateIndex) =>
        validateObjectivePredicate(predicate, `${path}.allOf.${predicateIndex}`, pack, seedNamespace, issues));
    }
  });

  value.forEach((item, index) => {
    if (!isRecord(item) || !Array.isArray(item.dependsOn)) return;
    item.dependsOn.forEach((dependency, dependencyIndex) => {
      if (typeof dependency !== "string" || !dependency.trim()) return;
      const path = `objectives.${index}.dependsOn.${dependencyIndex}`;
      if (dependency === item.id) issues.push(issue(path, "self_dependency", "An objective cannot depend on itself"));
      else if (!ids.has(dependency)) issues.push(issue(path, "missing_objective", `Objective dependency is not declared: ${dependency}`));
    });
  });
  validateObjectiveCycles(value, ids, issues);
}

function validateObjectivePredicate(
  value: unknown,
  path: string,
  pack: Record<string, unknown>,
  seedNamespace: Map<string, string>,
  issues: ValidationIssue[],
) {
  if (!requireRecord(value, path, issues)) return;
  if (!requireEnum(value.kind, OBJECTIVE_PREDICATE_KINDS, `${path}.kind`, issues)) {
    if (typeof value.kind === "string") {
      const last = issues.at(-1);
      if (last?.path === `${path}.kind`) issues.pop();
      issues.push(issue(`${path}.kind`, "unsupported_predicate", `Unsupported objective predicate: ${value.kind}`));
    }
    return;
  }

  switch (value.kind) {
    case "record_status": {
      rejectUndeclaredFields(value, ["kind", "recordType", "record", "status"], path, issues);
      if (requireEnum(value.recordType, OBJECTIVE_RECORD_TYPES, `${path}.recordType`, issues)) {
        requireEnum(value.status, RECORD_STATUS_VALUES[value.recordType], `${path}.status`, issues);
        validateSeedReference(value.record, `${path}.record`, [value.recordType], seedNamespace, issues);
      }
      requireString(value.record, `${path}.record`, issues);
      return;
    }
    case "event_committed":
      rejectUndeclaredFields(value, ["kind", "actionId"], path, issues);
      if (requireString(value.actionId, `${path}.actionId`, issues) && !isConsequentialAction(pack, value.actionId)) {
        issues.push(issue(`${path}.actionId`, "invalid_action", `Action is not an installed consequential action: ${value.actionId}`));
      }
      return;
    case "interaction_with":
      rejectUndeclaredFields(value, ["kind", "person"], path, issues);
      requireString(value.person, `${path}.person`, issues);
      validateSeedReference(value.person, `${path}.person`, ["person"], seedNamespace, issues);
      return;
    case "dependency_status":
      rejectUndeclaredFields(value, ["kind", "dependency", "status"], path, issues);
      requireString(value.dependency, `${path}.dependency`, issues);
      validateSeedReference(value.dependency, `${path}.dependency`, ["dependency"], seedNamespace, issues);
      requireEnum(value.status, DEPENDENCY_STATUSES, `${path}.status`, issues);
  }
}

function rejectUndeclaredFields(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  issues: ValidationIssue[],
) {
  for (const field of Object.keys(value)) {
    if (!allowed.includes(field)) issues.push(issue(`${path}.${field}`, "undeclared_field", `Field is not declared for this predicate: ${field}`));
  }
}

function isConsequentialAction(pack: Record<string, unknown>, actionId: string): boolean {
  if (actionId === "core.advance_time") return true;
  if (!Array.isArray(pack.actions)) return false;
  const declaration = listActionDeclarations(pack as unknown as ScenarioPack)
    .find((candidate) => candidate.id === actionId);
  return Boolean(
    declaration &&
    actionMetadataRegistry.isRegistered(declaration.handler) &&
    actionMetadataRegistry.resolve(declaration.handler).consequential,
  );
}

function validateObjectiveCycles(value: unknown[], ids: Map<string, number>, issues: ValidationIssue[]) {
  const state = new Map<string, "visiting" | "visited">();
  const visit = (id: string): boolean => {
    if (state.get(id) === "visiting") return true;
    if (state.get(id) === "visited") return false;
    state.set(id, "visiting");
    const item = value[ids.get(id)!];
    const dependencies = isRecord(item) && Array.isArray(item.dependsOn) ? item.dependsOn : [];
    for (const dependency of dependencies) {
      if (typeof dependency === "string" && ids.has(dependency) && visit(dependency)) return true;
    }
    state.set(id, "visited");
    return false;
  };
  for (const id of ids.keys()) {
    if (visit(id)) {
      const index = ids.get(id)!;
      issues.push(issue(`objectives.${index}.dependsOn`, "dependency_cycle", `Objective dependency graph contains a cycle involving ${id}`));
      return;
    }
  }
}

function validateSeedMessages(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachOptionalSeedRecord(value, "messages", issues, (item, path) => {
    validateSeedKey(item.key, `${path}.key`, "message", namespace, issues);
    requireEnum(item.direction, MESSAGE_DIRECTIONS, `${path}.direction`, issues);
    for (const key of ["from", "to", "subject", "body"] as const) requireString(item[key], `${path}.${key}`, issues);
    validateOptionalOffset(item.tsOffsetMinutes, `${path}.tsOffsetMinutes`, issues);
    if (item.immutable !== undefined) requireBoolean(item.immutable, `${path}.immutable`, issues);
    if (item.status !== undefined) {
      requireEnum(item.status, MESSAGE_DIRECTIONS, `${path}.status`, issues);
      if (MESSAGE_DIRECTIONS.includes(item.direction as never) && item.status !== item.direction) {
        issues.push(issue(`${path}.status`, "invalid_status", `${path}.status must match direction`));
      }
    }
  });
}

function validateSeedTasks(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachOptionalSeedRecord(value, "tasks", issues, (item, path) => {
    validateSeedKey(item.key, `${path}.key`, "task", namespace, issues);
    for (const key of ["title", "owner", "source"] as const) requireString(item[key], `${path}.${key}`, issues);
    validateOptionalNullableOffset(item.dueOffsetMinutes, `${path}.dueOffsetMinutes`, issues);
    if (item.status !== undefined) requireEnum(item.status, TASK_STATUSES, `${path}.status`, issues);
    if (item.blocker !== undefined && item.blocker !== null) requireString(item.blocker, `${path}.blocker`, issues);
  });
}

function validateSeedCalendar(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachOptionalSeedRecord(value, "calendar", issues, (item, path) => {
    validateSeedKey(item.key, `${path}.key`, "calendar", namespace, issues);
    requireString(item.title, `${path}.title`, issues);
    const validStart = requireOffset(item.startOffsetMinutes, `${path}.startOffsetMinutes`, issues);
    const validEnd = requireOffset(item.endOffsetMinutes, `${path}.endOffsetMinutes`, issues);
    if (validStart && validEnd && (item.endOffsetMinutes as number) <= (item.startOffsetMinutes as number)) {
      issues.push(issue(`${path}.endOffsetMinutes`, "invalid_range", `${path}.endOffsetMinutes must be after startOffsetMinutes`));
    }
    requireString(item.location, `${path}.location`, issues);
    if (item.status !== undefined) requireEnum(item.status, CALENDAR_STATUSES, `${path}.status`, issues);
  });
}

function validateSeedPeople(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachOptionalSeedRecord(value, "people", issues, (item, path) => {
    validateSeedKey(item.key, `${path}.key`, "person", namespace, issues);
    for (const key of ["name", "role", "organization"] as const) requireString(item[key], `${path}.${key}`, issues);
    validateOptionalNullableOffset(item.lastInteractionOffsetMinutes, `${path}.lastInteractionOffsetMinutes`, issues);
    validateOptionalStringArray(item.relationshipEvidence, `${path}.relationshipEvidence`, issues);
  });
}

function validateSeedMatters(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachOptionalSeedRecord(value, "matters", issues, (item, path) => {
    validateSeedKey(item.key, `${path}.key`, "matter", namespace, issues);
    for (const key of ["title", "type", "summary"] as const) requireString(item[key], `${path}.${key}`, issues);
    if (item.status !== undefined) requireEnum(item.status, MATTER_STATUSES, `${path}.status`, issues);
    validateOptionalStringArray(item.linkedRecords, `${path}.linkedRecords`, issues);
  });
}

function validateSeedDocuments(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachOptionalSeedRecord(value, "documents", issues, (item, path) => {
    validateSeedKey(item.key, `${path}.key`, "document", namespace, issues);
    for (const key of ["title", "kind", "body", "provenance"] as const) requireString(item[key], `${path}.${key}`, issues);
    if (item.status !== undefined) requireEnum(item.status, DOCUMENT_STATUSES, `${path}.status`, issues);
    if (item.version !== undefined && (!Number.isSafeInteger(item.version) || (item.version as number) < 1)) {
      issues.push(issue(`${path}.version`, "invalid_number", `${path}.version must be a positive integer`));
    }
    validateOptionalOffset(item.createdOffsetMinutes, `${path}.createdOffsetMinutes`, issues);
  });
}

function validateSeedKnowledge(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachOptionalSeedRecord(value, "knowledge", issues, (item, path) => {
    validateSeedKey(item.key, `${path}.key`, "knowledge", namespace, issues);
    requireEnum(item.classification, KNOWLEDGE_CLASSIFICATIONS, `${path}.classification`, issues);
    requireString(item.statement, `${path}.statement`, issues);
    requireString(item.provenance, `${path}.provenance`, issues);
  });
}

function validateSeedDependencies(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachOptionalSeedRecord(value, "dependencies", issues, (item, path) => {
    validateSeedKey(item.key, `${path}.key`, "dependency", namespace, issues);
    requireEnum(item.type, DEPENDENCY_TYPES, `${path}.type`, issues);
    requireString(item.title, `${path}.title`, issues);
    requireString(item.requestedFrom, `${path}.requestedFrom`, issues);
    validateOptionalOffset(item.createdOffsetMinutes, `${path}.createdOffsetMinutes`, issues);
    validateOptionalNullableOffset(item.dueOffsetMinutes, `${path}.dueOffsetMinutes`, issues);
    if (item.status !== undefined) requireEnum(item.status, DEPENDENCY_STATUSES, `${path}.status`, issues);
    validateOptionalNullableOffset(item.resolvedOffsetMinutes, `${path}.resolvedOffsetMinutes`, issues);
    const effectiveStatus = item.status ?? "pending";
    if (effectiveStatus === "resolved" && typeof item.resolvedOffsetMinutes !== "number") {
      issues.push(issue(`${path}.resolvedOffsetMinutes`, "missing_offset", `${path}.resolvedOffsetMinutes is required for a resolved dependency`));
    }
    if (effectiveStatus !== "resolved" && item.resolvedOffsetMinutes != null) {
      issues.push(issue(`${path}.resolvedOffsetMinutes`, "invalid_status", `${path}.resolvedOffsetMinutes requires resolved status`));
    }
  });
}

function validateSeedScheduledConsequences(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachOptionalSeedRecord(value, "scheduledConsequences", issues, (item, path) => {
    validateSeedKey(item.key, `${path}.key`, "scheduledConsequence", namespace, issues);
    requireOffset(item.dueOffsetMinutes, `${path}.dueOffsetMinutes`, issues);
    if (requireString(item.ruleId, `${path}.ruleId`, issues) && !SCHEDULED_RULE_IDS.includes(item.ruleId as never)) {
      issues.push(issue(`${path}.ruleId`, "unknown_rule", `Unsupported scheduled rule: ${item.ruleId}`));
    }
    requireString(item.dependency, `${path}.dependency`, issues);
    if (requireRecord(item.message, `${path}.message`, issues)) {
      for (const key of ["from", "to", "subject", "body"] as const) requireString(item.message[key], `${path}.message.${key}`, issues);
    }
  });
}

function validateSeedRelationships(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  const people = new Set<string>();
  forEachOptionalSeedRecord(value, "relationships", issues, (item, path) => {
    if (requireString(item.person, `${path}.person`, issues)) {
      if (people.has(item.person)) issues.push(issue(`${path}.person`, "duplicate_person", `Duplicate relationship for person: ${item.person}`));
      people.add(item.person);
    }
    if (requireArray(item.evidence, `${path}.evidence`, issues)) {
      item.evidence.forEach((entry, index) => requireString(entry, `${path}.evidence.${index}`, issues));
    }
    validateSeedReference(item.person, `${path}.person`, ["person"], namespace, issues);
  });
}

function validateSeedSceneProfiles(value: unknown, namespace: Map<string, string>, issues: ValidationIssue[]) {
  const people = new Set<string>();
  forEachOptionalSeedRecord(value, "sceneProfiles", issues, (item, path) => {
    if (requireString(item.person, `${path}.person`, issues)) {
      if (people.has(item.person)) issues.push(issue(`${path}.person`, "duplicate_person", `Duplicate scene profile for person: ${item.person}`));
      people.add(item.person);
    }
    if (requireArray(item.responses, `${path}.responses`, issues)) {
      if (!item.responses.length) issues.push(issue(`${path}.responses`, "min_items", `${path}.responses must contain at least one response`));
      item.responses.forEach((entry, index) => requireString(entry, `${path}.responses.${index}`, issues));
    }
    validateSeedReference(item.person, `${path}.person`, ["person"], namespace, issues);
  });
}

function validateSeedReferences(seed: Record<string, unknown>, namespace: Map<string, string>, issues: ValidationIssue[]) {
  forEachSeedRecord(seed.tasks, "tasks", (item, path) => {
    validateSeedReference(item.source, `${path}.source`, ["message"], namespace, issues);
    if (item.blocker !== undefined && item.blocker !== null) validateSeedReference(item.blocker, `${path}.blocker`, ["dependency"], namespace, issues);
  });
  forEachSeedRecord(seed.matters, "matters", (item, path) => {
    if (!Array.isArray(item.linkedRecords)) return;
    item.linkedRecords.forEach((reference, index) => validateSeedReference(reference, `${path}.linkedRecords.${index}`, RECORD_SEED_KINDS, namespace, issues));
  });
  forEachSeedRecord(seed.documents, "documents", (item, path) => validateSeedReference(item.provenance, `${path}.provenance`, RECORD_SEED_KINDS, namespace, issues));
  forEachSeedRecord(seed.knowledge, "knowledge", (item, path) => validateSeedReference(item.provenance, `${path}.provenance`, RECORD_SEED_KINDS, namespace, issues));
  forEachSeedRecord(seed.dependencies, "dependencies", (item, path) => validateSeedReference(item.requestedFrom, `${path}.requestedFrom`, ["person"], namespace, issues));
  forEachSeedRecord(seed.scheduledConsequences, "scheduledConsequences", (item, path) => validateSeedReference(item.dependency, `${path}.dependency`, ["dependency"], namespace, issues));
}

function forEachOptionalSeedRecord(
  value: unknown,
  collection: string,
  issues: ValidationIssue[],
  visit: (item: Record<string, unknown>, path: string) => void,
) {
  if (value === undefined) return;
  if (!requireArray(value, `seed.${collection}`, issues)) return;
  value.forEach((item, index) => {
    const path = `seed.${collection}.${index}`;
    if (requireRecord(item, path, issues)) visit(item, path);
  });
}

function forEachSeedRecord(value: unknown, collection: string, visit: (item: Record<string, unknown>, path: string) => void) {
  if (!Array.isArray(value)) return;
  value.forEach((item, index) => {
    if (isRecord(item)) visit(item, `seed.${collection}.${index}`);
  });
}

function validateSeedKey(value: unknown, path: string, kind: string, namespace: Map<string, string>, issues: ValidationIssue[]) {
  if (!validateId(value, path, issues)) return;
  if (namespace.has(value)) issues.push(issue(path, "duplicate_key", `Duplicate seed key: ${value}`));
  else namespace.set(value, kind);
}

function validateSeedReference(
  value: unknown,
  path: string,
  allowedKinds: Iterable<string>,
  namespace: Map<string, string>,
  issues: ValidationIssue[],
) {
  if (typeof value !== "string" || !value.trim()) return;
  const kind = namespace.get(value);
  if (!kind) {
    issues.push(issue(path, "missing_reference", `Seed reference is not declared: ${value}`));
    return;
  }
  if (!new Set(allowedKinds).has(kind)) {
    issues.push(issue(path, "wrong_reference_kind", `Seed reference ${value} has kind ${kind}`));
  }
}

function requireOffset(value: unknown, path: string, issues: ValidationIssue[]): value is number {
  if (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    Math.abs(value) <= MAX_TIMESTAMP_OFFSET_MINUTES
  ) return true;
  issues.push(issue(path, "invalid_offset", `${path} must be a finite integer minute offset`));
  return false;
}

function validateOptionalOffset(value: unknown, path: string, issues: ValidationIssue[]) {
  if (value !== undefined) requireOffset(value, path, issues);
}

function validateOptionalNullableOffset(value: unknown, path: string, issues: ValidationIssue[]) {
  if (value !== undefined && value !== null) requireOffset(value, path, issues);
}

function validateId(value: unknown, path: string, issues: ValidationIssue[]): value is string {
  if (!requireString(value, path, issues)) return false;
  if (ID_PATTERN.test(value)) return true;
  issues.push(issue(path, "invalid_id", `${path} must use lowercase letters, numbers, dots, underscores, or hyphens`));
  return false;
}

function validateOptionalStringArray(value: unknown, path: string, issues: ValidationIssue[]) {
  if (value === undefined) return;
  if (!requireArray(value, path, issues)) return;
  value.forEach((item, index) => requireString(item, `${path}.${index}`, issues));
}
