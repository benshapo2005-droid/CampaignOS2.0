import type { CanonicalEvent } from "../kernel/types.ts";
import {
  isIsoDate,
  issue,
  requireArray,
  requireEnum,
  requireNumber,
  requireRecord,
  requireString,
  result,
  type ValidationIssue,
  type ValidationResult,
} from "./validation.ts";

export function validateCanonicalEvent(value: unknown, path = "event"): ValidationResult<CanonicalEvent> {
  const issues: ValidationIssue[] = [];
  if (!requireRecord(value, path, issues)) return { ok: false, issues };
  requireString(value.id, `${path}.id`, issues);
  if (!isIsoDate(value.ts)) issues.push(issue(`${path}.ts`, "invalid_datetime", `${path}.ts must be an ISO-8601 timestamp`));
  requireString(value.type, `${path}.type`, issues);
  requireString(value.actor, `${path}.actor`, issues);
  requireString(value.source, `${path}.source`, issues);
  if (requireArray(value.affectedIds, `${path}.affectedIds`, issues)) {
    value.affectedIds.forEach((item, index) => requireString(item, `${path}.affectedIds.${index}`, issues));
  }
  requireRecord(value.payload, `${path}.payload`, issues);
  requireEnum(value.visibility, ["player", "developer"] as const, `${path}.visibility`, issues);
  validateNullableString(value.causationId, `${path}.causationId`, issues);
  validateNullableString(value.correlationId, `${path}.correlationId`, issues);
  requireNumber(value.stateVersionBefore, `${path}.stateVersionBefore`, issues);
  requireNumber(value.stateVersionAfter, `${path}.stateVersionAfter`, issues);
  return result<CanonicalEvent>(value, issues);
}

function validateNullableString(value: unknown, path: string, issues: ValidationIssue[]) {
  if (value !== null) requireString(value, path, issues);
}
