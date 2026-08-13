import type { AIRole } from "../ai/types.ts";
import type { CampaignSettings, CommitRequest } from "../kernel/types.ts";

export type CreateCampaignCommand = {
  packId: string;
  roleId: string;
  displayName: string;
  pronouns?: string;
  startAt?: string;
  title?: string;
  settings?: Partial<CampaignSettings>;
  location?: string;
  briefing?: string;
};

export type CommitCommand = CommitRequest & { campaignId: string };
export type AdvanceTimeCommand = {
  campaignId: string;
  expectedVersion: number;
  minutes: number;
  idempotencyKey: string;
};
export type AIClientContext = {
  selectedRecordId?: string;
  participant?: string;
  purpose?: string;
};
export type AICommand = { campaignId: string; role: AIRole; task: string; context?: AIClientContext };
