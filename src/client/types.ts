import type { CapabilityReport, DeveloperSnapshot, PlayerCampaignProjection } from "../projections/types.ts";

export type CampaignSummary = {
  id: string;
  title: string;
  scenarioPackId: string;
  scenarioPackVersion: string;
  stateVersion: number;
  updatedAt: string;
};

export type Capabilities = CapabilityReport;
export type PreparedAction = {
  sourceActionId: string;
  actionId: string | null;
  label: string;
  kind:
    | "message"
    | "document"
    | "task"
    | "scene"
    | "close_scene"
    | "open_action"
    | "calendar"
    | "dependency";
  idempotencyKey: string;
  values: Record<string, string | boolean | string[]>;
};
export type { DeveloperSnapshot, PlayerCampaignProjection };
