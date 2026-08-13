export type ValidationIssue = {
  path: string;
  code: string;
  message: string;
};

export type ValidationResult<T> =
  | { ok: true; value: T; issues: [] }
  | { ok: false; issues: ValidationIssue[] };

export class StructuredValidationError extends Error {
  readonly code = "VALIDATION_FAILED";
  readonly issues: ValidationIssue[];

  constructor(issues: ValidationIssue[]) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "));
    this.issues = issues;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Date.parse(value));
}

export function issue(path: string, code: string, message: string): ValidationIssue {
  return { path, code, message };
}

export function result<T>(value: unknown, issues: ValidationIssue[]): ValidationResult<T> {
  return issues.length ? { ok: false, issues } : { ok: true, value: value as T, issues: [] };
}

export function requireRecord(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): value is Record<string, unknown> {
  if (isRecord(value)) return true;
  issues.push(issue(path, "invalid_type", `${path} must be an object`));
  return false;
}

export function requireArray(value: unknown, path: string, issues: ValidationIssue[]): value is unknown[] {
  if (Array.isArray(value)) return true;
  issues.push(issue(path, "invalid_type", `${path} must be an array`));
  return false;
}

export function requireString(value: unknown, path: string, issues: ValidationIssue[]): value is string {
  if (typeof value === "string" && value.trim()) return true;
  issues.push(issue(path, "invalid_string", `${path} must be a non-empty string`));
  return false;
}

export function requireNumber(value: unknown, path: string, issues: ValidationIssue[]): value is number {
  if (typeof value === "number" && Number.isFinite(value)) return true;
  issues.push(issue(path, "invalid_number", `${path} must be a finite number`));
  return false;
}

export function requireBoolean(value: unknown, path: string, issues: ValidationIssue[]): value is boolean {
  if (typeof value === "boolean") return true;
  issues.push(issue(path, "invalid_boolean", `${path} must be a boolean`));
  return false;
}

export function requireEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string,
  issues: ValidationIssue[],
): value is T {
  if (typeof value === "string" && allowed.includes(value as T)) return true;
  issues.push(issue(path, "invalid_enum", `${path} must be one of: ${allowed.join(", ")}`));
  return false;
}
