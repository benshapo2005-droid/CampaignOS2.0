import type { AuthenticatedActor, IdentityEvidence } from "./authentication.ts";
import type { CampaignState } from "../kernel/types.ts";
import type {
  CampaignSummary,
  PersistenceAdapter,
  PersistenceHealth,
  ResolvedOwner,
  StoredFileRecord,
} from "./persistence-types.ts";

type StoredCampaign = {
  ownerId: string;
  state: CampaignState;
  updatedAt: string;
};

export type MemoryPersistenceOptions = {
  ownerIdFactory?: () => string;
};

export class MemoryPersistenceAdapter implements PersistenceAdapter {
  private readonly ownerIdFactory: () => string;
  private readonly aliases = new Map<string, string>();
  private readonly campaigns = new Map<string, StoredCampaign>();
  private readonly hiddenStates = new Map<string, Record<string, unknown>>();
  private readonly files = new Map<string, StoredFileRecord>();

  constructor(options: MemoryPersistenceOptions = {}) {
    this.ownerIdFactory = options.ownerIdFactory ?? (() => `owner-${crypto.randomUUID()}`);
  }

  async resolveOwner(actor: AuthenticatedActor): Promise<ResolvedOwner> {
    const evidence = evidenceFor(actor);
    const matched = evidence
      .map((item) => ({ item, ownerId: this.aliases.get(aliasKey(item)) }))
      .filter((match): match is { item: IdentityEvidence; ownerId: string } => Boolean(match.ownerId));
    const ownerIds = [...new Set(matched.map((match) => match.ownerId))];
    if (ownerIds.length > 1) throw new Error("Verified identity aliases resolve to different owners");
    const ownerId = ownerIds[0] ?? this.ownerIdFactory();
    for (const item of evidence) this.aliases.set(aliasKey(item), ownerId);

    const legacyKeys = evidence
      .filter((item) => item.kind === "verified_email")
      .map((item) => item.value);
    for (const legacyKey of legacyKeys) this.claimLegacyOwner(legacyKey, ownerId);

    return {
      id: ownerId,
      matchedBy: matched[0]?.item.kind ?? evidence[0]!.kind,
      migratedLegacyKeys: legacyKeys,
    };
  }

  async listCampaigns(ownerId: string): Promise<CampaignSummary[]> {
    return [...this.campaigns.values()]
      .filter((item) => item.ownerId === ownerId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ state, updatedAt }) => ({
        id: state.campaignId,
        title: state.title,
        scenarioPackId: state.scenarioPackId,
        scenarioPackVersion: state.scenarioPackVersion,
        stateVersion: state.stateVersion,
        updatedAt,
      }));
  }

  async loadCampaign(ownerId: string, campaignId: string): Promise<CampaignState | null> {
    const stored = this.campaigns.get(campaignId);
    return stored?.ownerId === ownerId ? structuredClone(stored.state) : null;
  }

  async createCampaignBundle(
    ownerId: string,
    campaign: CampaignState,
    hiddenGMState: Record<string, unknown>,
  ): Promise<void> {
    if (this.campaigns.has(campaign.campaignId)) throw new Error("Campaign already exists");
    const updatedAt = new Date().toISOString();
    this.campaigns.set(campaign.campaignId, {
      ownerId,
      state: structuredClone(campaign),
      updatedAt,
    });
    this.hiddenStates.set(secretKey(ownerId, campaign.campaignId), structuredClone(hiddenGMState));
  }

  async saveCampaignBundle(
    ownerId: string,
    campaign: CampaignState,
    expectedVersion: number,
    hiddenGMState?: Record<string, unknown>,
  ): Promise<boolean> {
    const stored = this.campaigns.get(campaign.campaignId);
    if (!stored || stored.ownerId !== ownerId || stored.state.stateVersion !== expectedVersion) return false;
    const nextState = structuredClone(campaign);
    const nextHidden = hiddenGMState === undefined ? undefined : structuredClone(hiddenGMState);
    this.campaigns.set(campaign.campaignId, {
      ownerId,
      state: nextState,
      updatedAt: new Date().toISOString(),
    });
    if (nextHidden !== undefined) this.hiddenStates.set(secretKey(ownerId, campaign.campaignId), nextHidden);
    return true;
  }

  async loadHiddenGMState(ownerId: string, campaignId: string): Promise<Record<string, unknown> | null> {
    const hidden = this.hiddenStates.get(secretKey(ownerId, campaignId));
    return hidden ? structuredClone(hidden) : null;
  }

  async listStoredFiles(ownerId: string, campaignId: string): Promise<StoredFileRecord[]> {
    return [...this.files.values()]
      .filter((file) => file.ownerId === ownerId && file.campaignId === campaignId && file.status !== "deleted")
      .map((file) => structuredClone(file))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async loadStoredFile(ownerId: string, campaignId: string, fileId: string): Promise<StoredFileRecord | null> {
    const file = this.files.get(fileId);
    return file && file.ownerId === ownerId && file.campaignId === campaignId
      ? structuredClone(file)
      : null;
  }

  async createStoredFile(record: StoredFileRecord): Promise<void> {
    if (this.files.has(record.id)) throw new Error("Stored file already exists");
    this.files.set(record.id, structuredClone(record));
  }

  async finalizeStoredFile(ownerId: string, campaignId: string, fileId: string): Promise<StoredFileRecord> {
    return this.changeFileStatus(ownerId, campaignId, fileId, "available");
  }

  async markStoredFileFailed(ownerId: string, campaignId: string, fileId: string): Promise<void> {
    await this.changeFileStatus(ownerId, campaignId, fileId, "failed");
  }

  async beginStoredFileDeletion(ownerId: string, campaignId: string, fileId: string): Promise<void> {
    const existing = await this.loadStoredFile(ownerId, campaignId, fileId);
    if (existing?.status === "deleting" || existing?.status === "deleted") return;
    await this.changeFileStatus(ownerId, campaignId, fileId, "deleting");
  }

  async markStoredFileDeleted(ownerId: string, campaignId: string, fileId: string): Promise<void> {
    const existing = await this.loadStoredFile(ownerId, campaignId, fileId);
    if (existing?.status === "deleted") return;
    await this.changeFileStatus(ownerId, campaignId, fileId, "deleted");
  }

  async checkHealth(): Promise<PersistenceHealth> {
    return { ok: true };
  }

  private claimLegacyOwner(legacyOwnerId: string, ownerId: string) {
    for (const [campaignId, stored] of this.campaigns) {
      if (stored.ownerId !== legacyOwnerId) continue;
      this.campaigns.set(campaignId, { ...stored, ownerId });
      const hidden = this.hiddenStates.get(secretKey(legacyOwnerId, campaignId));
      if (hidden) {
        this.hiddenStates.delete(secretKey(legacyOwnerId, campaignId));
        this.hiddenStates.set(secretKey(ownerId, campaignId), hidden);
      }
    }
    for (const [fileId, file] of this.files) {
      if (file.ownerId === legacyOwnerId) this.files.set(fileId, { ...file, ownerId });
    }
  }

  private changeFileStatus(
    ownerId: string,
    campaignId: string,
    fileId: string,
    status: StoredFileRecord["status"],
  ) {
    const file = this.files.get(fileId);
    if (!file || file.ownerId !== ownerId || file.campaignId !== campaignId) {
      throw new Error("Stored file not found");
    }
    const updated = { ...file, status, updatedAt: new Date().toISOString() };
    this.files.set(fileId, updated);
    return structuredClone(updated);
  }
}

function evidenceFor(actor: AuthenticatedActor): IdentityEvidence[] {
  if (actor.identityEvidence?.length) return structuredClone(actor.identityEvidence);
  if (actor.source === "local_preview") {
    return [{ kind: "local_preview", value: actor.id, source: "local_preview" }];
  }
  return [{ kind: "verified_email", value: actor.email.toLowerCase(), source: actor.source }];
}

function aliasKey(evidence: IdentityEvidence) {
  return `${evidence.kind}:${evidence.value}`;
}

function secretKey(ownerId: string, campaignId: string) {
  return `${ownerId}:${campaignId}`;
}
