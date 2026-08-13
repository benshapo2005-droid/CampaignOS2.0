import type { AuthenticatedActor } from "./authentication.ts";
import type { CampaignState } from "../kernel/types.ts";

export type CampaignSummary = {
  id: string;
  title: string;
  scenarioPackId: string;
  scenarioPackVersion: string;
  stateVersion: number;
  updatedAt: string;
};

export type ResolvedOwner = {
  id: string;
  matchedBy: "platform_account" | "verified_email" | "local_preview";
  migratedLegacyKeys: string[];
};

export type PersistenceHealth = { ok: true } | { ok: false; code: "D1_SCHEMA_UNAVAILABLE" };

export type StoredFileStatus = "pending" | "available" | "failed" | "deleting" | "deleted";

export type StoredFileRecord = {
  id: string;
  campaignId: string;
  ownerId: string;
  objectKey: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
  version: number;
  status: StoredFileStatus;
  createdAt: string;
  updatedAt: string;
};

export type StoredFileMetadata = Omit<StoredFileRecord, "ownerId" | "objectKey">;

export interface PersistenceAdapter {
  resolveOwner(actor: AuthenticatedActor): Promise<ResolvedOwner>;
  listCampaigns(ownerId: string): Promise<CampaignSummary[]>;
  loadCampaign(ownerId: string, campaignId: string): Promise<CampaignState | null>;
  createCampaignBundle(ownerId: string, campaign: CampaignState, hiddenGMState: Record<string, unknown>): Promise<void>;
  saveCampaignBundle(
    ownerId: string,
    campaign: CampaignState,
    expectedVersion: number,
    hiddenGMState?: Record<string, unknown>,
  ): Promise<boolean>;
  loadHiddenGMState(ownerId: string, campaignId: string): Promise<Record<string, unknown> | null>;
  listStoredFiles(ownerId: string, campaignId: string): Promise<StoredFileRecord[]>;
  loadStoredFile(ownerId: string, campaignId: string, fileId: string): Promise<StoredFileRecord | null>;
  createStoredFile(record: StoredFileRecord): Promise<void>;
  finalizeStoredFile(ownerId: string, campaignId: string, fileId: string): Promise<StoredFileRecord>;
  markStoredFileFailed(ownerId: string, campaignId: string, fileId: string): Promise<void>;
  beginStoredFileDeletion(ownerId: string, campaignId: string, fileId: string): Promise<void>;
  markStoredFileDeleted(ownerId: string, campaignId: string, fileId: string): Promise<void>;
  checkHealth(): Promise<PersistenceHealth>;
}
