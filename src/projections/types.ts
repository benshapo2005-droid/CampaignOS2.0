import type {
  ActionReceipt,
  CampaignState,
  CanonicalEvent,
  DependencyRecord,
  MigrationRecord,
  ScheduledEvent,
} from "../kernel/types.ts";
import type { PlayerObjectiveProgress } from "../kernel/objectives.ts";

export type PlayerCampaignProjection = Pick<
  CampaignState,
  | "engineSchemaVersion"
  | "campaignId"
  | "title"
  | "scenarioPackId"
  | "scenarioPackVersion"
  | "stateVersion"
  | "clock"
  | "player"
  | "navigation"
  | "records"
  | "knowledge"
  | "relationships"
  | "activeScene"
  | "settings"
> & {
  progress: PlayerObjectiveProgress;
  timeline: CanonicalEvent[];
  dependencySummaries: Array<
    Pick<
      DependencyRecord,
      "id" | "type" | "title" | "requestedFrom" | "createdAt" | "dueAt" | "status" | "resolvedAt"
    >
  >;
};

export type CapabilityLevel = "active" | "degraded" | "unavailable";
export type CapabilityReport = Record<string, {
  adapter: string;
  level: CapabilityLevel;
  status: string;
  checkedAt: string;
  [key: string]: unknown;
}>;
export type HiddenStateBoundaryReport = Record<string, unknown>;

export type DeveloperSnapshot = {
  engineSchemaVersion: number;
  scenarioPackId: string;
  scenarioPackVersion: string;
  stateVersion: number;
  eventLog: CanonicalEvent[];
  scheduledEvents: ScheduledEvent[];
  dependencies: DependencyRecord[];
  actionReceipts: ActionReceipt[];
  migrations: MigrationRecord[];
  validationFailures: string[];
  scenarioValidationFailures: string[];
  capabilities: CapabilityReport;
  hiddenStateBoundary: HiddenStateBoundaryReport;
};
