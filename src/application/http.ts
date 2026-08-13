import { AuthenticationRequiredError } from "../adapters/authentication.ts";
import { IdempotencyConflictError, StateConflictError } from "../kernel/index.ts";
import { ActionValidationError } from "../rules/action-validation.ts";
import { isRecord, issue, StructuredValidationError, type ValidationIssue } from "../schemas/validation.ts";
import { ScenarioPackVersionUnavailableError } from "../scenario/registry.ts";
import type { AICommand, AdvanceTimeCommand, CommitCommand, CreateCampaignCommand } from "./commands.ts";
import { CampaignNotFoundError, NativeCapabilityUnavailableError, StorageUnavailableError } from "./errors.ts";
import { FileStorageUnavailableError, FileValidationError, StoredFileNotFoundError } from "./file-service.ts";

export type ParsedSimulationOperation =
  | { operation: "create"; input: CreateCampaignCommand }
  | { operation: "import"; serialized: string }
  | { operation: "export"; campaignId: string }
  | { operation: "ownerBackup"; campaignId: string }
  | ({ operation: "commit" } & CommitCommand)
  | ({ operation: "advance" } & AdvanceTimeCommand)
  | ({ operation: "ai" } & AICommand)
  | { operation: "developerSnapshot"; campaignId: string };

export class UnknownOperationError extends Error {
  readonly code = "UNKNOWN_OPERATION";
}

export function parseSimulationCommand(value: unknown): ParsedSimulationOperation {
  if (!isRecord(value)) throw new StructuredValidationError([issue("body", "invalid_type", "body must be an object")]);
  const operation = stringField(value.operation, "operation");
  switch (operation) {
    case "create": {
      const input = objectField(value.input, "input");
      return {
        operation,
        input: {
          packId: stringField(input.packId, "input.packId"),
          roleId: stringField(input.roleId, "input.roleId"),
          displayName: stringField(input.displayName, "input.displayName"),
          pronouns: optionalString(input.pronouns),
          startAt: optionalString(input.startAt),
          title: optionalString(input.title),
          settings: isRecord(input.settings) ? input.settings as CreateCampaignCommand["settings"] : undefined,
          location: optionalString(input.location),
          briefing: optionalString(input.briefing),
        },
      };
    }
    case "import": return { operation, serialized: stringField(value.serialized, "serialized") };
    case "export": return { operation, campaignId: stringField(value.campaignId, "campaignId") };
    case "ownerBackup": return { operation, campaignId: stringField(value.campaignId, "campaignId") };
    case "commit": {
      const request = objectField(value.request, "request");
      const issues: ValidationIssue[] = [];
      const actionId = collectString(request.actionId, "request.actionId", issues);
      const expectedVersion = collectNumber(request.expectedVersion, "request.expectedVersion", issues);
      const idempotencyKey = collectString(request.idempotencyKey, "request.idempotencyKey", issues);
      if (issues.length) throw new StructuredValidationError(issues);
      return {
        operation,
        campaignId: stringField(value.campaignId, "campaignId"),
        actionId,
        expectedVersion,
        idempotencyKey,
        confirmed: request.confirmed === true,
        payload: request.payload === undefined ? {} : objectField(request.payload, "request.payload"),
      };
    }
    case "advance": return {
      operation,
      campaignId: stringField(value.campaignId, "campaignId"),
      expectedVersion: numberField(value.expectedVersion, "expectedVersion"),
      minutes: numberField(value.minutes, "minutes"),
      idempotencyKey: stringField(value.idempotencyKey, "idempotencyKey"),
    };
    case "ai": {
      const role = stringField(value.role, "role");
      if (!["director", "sceneActor", "workAssistant", "openActionInterpreter"].includes(role)) {
        throw new StructuredValidationError([issue("role", "invalid_enum", "role is not a recognized AI role")]);
      }
      const context = value.context === undefined ? {} : objectField(value.context, "context");
      const issues: ValidationIssue[] = [];
      const allowedContextFields = new Set(["selectedRecordId", "participant", "purpose"]);
      for (const key of Object.keys(context)) {
        if (!allowedContextFields.has(key)) {
          issues.push(issue(`context.${key}`, "unknown_field", `context.${key} is not accepted`));
        }
      }
      const selectedRecordId = collectOptionalString(context.selectedRecordId, "context.selectedRecordId", issues);
      const participant = collectOptionalString(context.participant, "context.participant", issues);
      const purpose = collectOptionalString(context.purpose, "context.purpose", issues);
      if (issues.length) throw new StructuredValidationError(issues);
      return {
        operation,
        campaignId: stringField(value.campaignId, "campaignId"),
        role: role as AICommand["role"],
        task: stringField(value.task, "task"),
        context: { selectedRecordId, participant, purpose },
      };
    }
    case "developerSnapshot": return { operation, campaignId: stringField(value.campaignId, "campaignId") };
    default: throw new UnknownOperationError(`Unknown operation: ${operation}`);
  }
}

export function applicationErrorResponse(error: unknown): Response {
  if (error instanceof AuthenticationRequiredError) return jsonError(401, "AUTHENTICATION_REQUIRED", "Sign in with ChatGPT to continue");
  if (error instanceof CampaignNotFoundError) return jsonError(404, error.code, error.message);
  if (error instanceof StoredFileNotFoundError) return jsonError(404, error.code, error.message);
  if (error instanceof FileValidationError) return jsonError(422, error.code, error.message);
  if (error instanceof FileStorageUnavailableError) return jsonError(503, error.code, "File storage is temporarily unavailable");
  if (error instanceof NativeCapabilityUnavailableError) return jsonError(403, error.code, error.message);
  if (error instanceof StructuredValidationError) return Response.json({ error: "Request validation failed", code: error.code, issues: error.issues }, { status: 422 });
  if (error instanceof ActionValidationError) return jsonError(422, error.code, error.message);
  if (error instanceof StateConflictError) return Response.json({ error: error.message, code: error.code, latestVersion: error.latestVersion }, { status: 409 });
  if (error instanceof IdempotencyConflictError) return jsonError(409, error.code, error.message);
  if (error instanceof StorageUnavailableError) return jsonError(503, error.code, "Simulation storage is temporarily unavailable");
  if (error instanceof ScenarioPackVersionUnavailableError) return jsonError(409, error.code, error.message);
  if (error instanceof UnknownOperationError) return jsonError(400, error.code, error.message);
  return jsonError(500, "UNEXPECTED_ERROR", "Simulation OS encountered an unexpected error");
}

function jsonError(status: number, code: string, error: string) { return Response.json({ error, code }, { status }); }
function optionalString(value: unknown) { return typeof value === "string" && value.trim() ? value.trim() : undefined; }
function objectField(value: unknown, path: string) {
  if (!isRecord(value)) throw new StructuredValidationError([issue(path, "invalid_type", `${path} must be an object`)]);
  return value;
}
function stringField(value: unknown, path: string) {
  const issues: ValidationIssue[] = [];
  const result = collectString(value, path, issues);
  if (issues.length) throw new StructuredValidationError(issues);
  return result;
}
function numberField(value: unknown, path: string) {
  const issues: ValidationIssue[] = [];
  const result = collectNumber(value, path, issues);
  if (issues.length) throw new StructuredValidationError(issues);
  return result;
}
function collectString(value: unknown, path: string, issues: ValidationIssue[]) {
  if (typeof value === "string" && value.trim()) return value.trim();
  issues.push(issue(path, "invalid_string", `${path} must be a non-empty string`));
  return "";
}
function collectNumber(value: unknown, path: string, issues: ValidationIssue[]) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  issues.push(issue(path, "invalid_number", `${path} must be a finite number`));
  return 0;
}
function collectOptionalString(value: unknown, path: string, issues: ValidationIssue[]) {
  if (value === undefined) return undefined;
  if (typeof value === "string" && value.trim()) return value.trim();
  issues.push(issue(path, "invalid_string", `${path} must be a non-empty string`));
  return undefined;
}
