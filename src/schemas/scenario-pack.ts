import type { ScenarioPack } from "../scenario/types.ts";
import { isRegisteredModuleRenderer } from "../registries/modules.ts";
import { actionMetadataRegistry } from "../registries/action-metadata.ts";
import { actionValidatorRegistry } from "../registries/action-validators.ts";
import { prerequisiteRuleRegistry } from "../registries/prerequisites.ts";
import {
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
  validateSeed(value.seed, issues);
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

function validateSeed(value: unknown, issues: ValidationIssue[]) {
  if (!requireRecord(value, "seed", issues)) return;
  if (value.clock !== undefined && requireRecord(value.clock, "seed.clock", issues)) {
    for (const key of ["ts", "timezone", "location"] as const) {
      if (value.clock[key] !== undefined) requireString(value.clock[key], `seed.clock.${key}`, issues);
    }
  }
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
