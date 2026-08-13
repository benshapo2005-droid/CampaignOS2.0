import type { AuthenticatedActor, IdentityEvidence } from "./authentication.ts";
import type { CampaignState } from "../kernel/types.ts";
import type {
  CampaignSummary,
  PersistenceAdapter,
  PersistenceHealth,
  ResolvedOwner,
  StoredFileRecord,
} from "./persistence-types.ts";

export type {
  CampaignSummary,
  PersistenceAdapter,
  PersistenceHealth,
  ResolvedOwner,
} from "./persistence-types.ts";

type D1Result<T = unknown> = {
  success: boolean;
  results?: T[];
  meta?: { changes?: number };
};

type D1Statement = {
  bind: (...values: unknown[]) => D1Statement;
  first: <T = unknown>() => Promise<T | null>;
  all: <T = unknown>() => Promise<D1Result<T>>;
  run: () => Promise<D1Result>;
};

type D1DatabaseLike = {
  prepare: (sql: string) => D1Statement;
  batch: (statements: D1Statement[]) => Promise<D1Result[]>;
};

export class D1PersistenceAdapter implements PersistenceAdapter {
  private readonly injectedDatabase?: D1DatabaseLike;
  private readonly ownerIdFactory: () => string;

  constructor(database?: D1DatabaseLike, ownerIdFactory: () => string = defaultOwnerId) {
    this.injectedDatabase = database;
    this.ownerIdFactory = ownerIdFactory;
  }

  private async database() {
    return this.injectedDatabase ?? databaseBinding();
  }

  async resolveOwner(actor: AuthenticatedActor): Promise<ResolvedOwner> {
    const db = await this.database();
    const evidence = normalizedEvidence(actor);
    const matches: Array<{ evidence: IdentityEvidence; ownerId: string }> = [];

    for (const item of evidence) {
      const row = await db
        .prepare("SELECT owner_id FROM owner_aliases WHERE kind = ? AND alias_value = ?")
        .bind(item.kind, item.value)
        .first<{ owner_id: string }>();
      if (row?.owner_id) matches.push({ evidence: item, ownerId: row.owner_id });
    }

    const matchedOwnerIds = [...new Set(matches.map((match) => match.ownerId))];
    if (matchedOwnerIds.length > 1) {
      throw new OwnerIdentityConflictError("Verified identity aliases resolve to different owners");
    }

    const ownerId = matchedOwnerIds[0] ?? this.ownerIdFactory();
    const statements: D1Statement[] = [];
    if (!matchedOwnerIds.length) {
      statements.push(
        db.prepare("INSERT INTO owners (id, created_at) VALUES (?, CURRENT_TIMESTAMP)").bind(ownerId),
      );
    }
    const matchedKeys = new Set(matches.map((match) => `${match.evidence.kind}:${match.evidence.value}`));
    for (const item of evidence) {
      if (matchedKeys.has(`${item.kind}:${item.value}`)) continue;
      statements.push(
        db
          .prepare(`INSERT INTO owner_aliases
            (owner_id, kind, alias_value, source, verified_at)
            VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`)
          .bind(ownerId, item.kind, item.value, item.source),
      );
    }

    const legacyKeys = evidence
      .filter(
        (item) =>
          item.kind === "verified_email" &&
          !matchedKeys.has(`${item.kind}:${item.value}`),
      )
      .map((item) => item.value);
    for (const legacyKey of legacyKeys) {
      statements.push(
        db.prepare("UPDATE campaigns SET owner_id = ? WHERE owner_id = ?").bind(ownerId, legacyKey),
        db.prepare("UPDATE campaign_secrets SET owner_id = ? WHERE owner_id = ?").bind(ownerId, legacyKey),
        db.prepare("UPDATE stored_files SET owner_id = ? WHERE owner_id = ?").bind(ownerId, legacyKey),
      );
    }
    if (statements.length) await db.batch(statements);

    const matchedBy = matches[0]?.evidence.kind ?? evidence[0]!.kind;
    return { id: ownerId, matchedBy, migratedLegacyKeys: legacyKeys };
  }

  async listCampaigns(ownerId: string): Promise<CampaignSummary[]> {
    const db = await this.database();
    const result = await db
      .prepare(`SELECT id, title, scenario_pack_id, scenario_pack_version, state_version, updated_at
        FROM campaigns WHERE owner_id = ? ORDER BY updated_at DESC`)
      .bind(ownerId)
      .all<Record<string, unknown>>();
    return (result.results ?? []).map((row) => ({
      id: String(row.id),
      title: String(row.title),
      scenarioPackId: String(row.scenario_pack_id),
      scenarioPackVersion: String(row.scenario_pack_version),
      stateVersion: Number(row.state_version),
      updatedAt: String(row.updated_at),
    }));
  }

  async loadCampaign(ownerId: string, campaignId: string): Promise<CampaignState | null> {
    const db = await this.database();
    const row = await db
      .prepare("SELECT state_json FROM campaigns WHERE id = ? AND owner_id = ?")
      .bind(campaignId, ownerId)
      .first<{ state_json: string }>();
    return row ? (JSON.parse(row.state_json) as CampaignState) : null;
  }

  async createCampaignBundle(
    ownerId: string,
    campaign: CampaignState,
    hiddenGMState: Record<string, unknown>,
  ): Promise<void> {
    const db = await this.database();
    await db.batch([
      db
        .prepare(`INSERT INTO campaigns
          (id, owner_id, title, scenario_pack_id, scenario_pack_version, state_version, state_json, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
        .bind(
          campaign.campaignId,
          ownerId,
          campaign.title,
          campaign.scenarioPackId,
          campaign.scenarioPackVersion,
          campaign.stateVersion,
          JSON.stringify(campaign),
        ),
      db
        .prepare(`INSERT INTO campaign_secrets
          (campaign_id, owner_id, engine_schema_version, secret_json, updated_at)
          VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`)
        .bind(campaign.campaignId, ownerId, campaign.engineSchemaVersion, JSON.stringify(hiddenGMState)),
    ]);
  }

  async saveCampaignBundle(
    ownerId: string,
    campaign: CampaignState,
    expectedVersion: number,
    hiddenGMState?: Record<string, unknown>,
  ): Promise<boolean> {
    const db = await this.database();
    const campaignUpdate = db
      .prepare(`UPDATE campaigns SET title = ?, scenario_pack_version = ?, state_version = ?, state_json = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND owner_id = ? AND state_version = ?`)
      .bind(
        campaign.title,
        campaign.scenarioPackVersion,
        campaign.stateVersion,
        JSON.stringify(campaign),
        campaign.campaignId,
        ownerId,
        expectedVersion,
      );
    if (hiddenGMState === undefined) {
      const result = await campaignUpdate.run();
      return Number(result.meta?.changes ?? 0) === 1;
    }

    const hiddenUpdate = db
      .prepare(`UPDATE campaign_secrets SET engine_schema_version = ?, secret_json = ?, updated_at = CURRENT_TIMESTAMP
        WHERE campaign_id = ? AND owner_id = ?
          AND EXISTS (
            SELECT 1 FROM campaigns
            WHERE id = ? AND owner_id = ? AND state_version = ?
          )`)
      .bind(
        campaign.engineSchemaVersion,
        JSON.stringify(hiddenGMState),
        campaign.campaignId,
        ownerId,
        campaign.campaignId,
        ownerId,
        expectedVersion,
      );
    const result = await db.batch([hiddenUpdate, campaignUpdate]);
    return Number(result[0]?.meta?.changes ?? 0) === 1 && Number(result[1]?.meta?.changes ?? 0) === 1;
  }

  async loadHiddenGMState(ownerId: string, campaignId: string): Promise<Record<string, unknown> | null> {
    const db = await this.database();
    const row = await db
      .prepare("SELECT secret_json FROM campaign_secrets WHERE campaign_id = ? AND owner_id = ?")
      .bind(campaignId, ownerId)
      .first<{ secret_json: string }>();
    return row ? (JSON.parse(row.secret_json) as Record<string, unknown>) : null;
  }

  async listStoredFiles(ownerId: string, campaignId: string): Promise<StoredFileRecord[]> {
    const db = await this.database();
    const result = await db
      .prepare(`SELECT id, campaign_id, owner_id, object_key, filename, content_type,
        size_bytes, checksum_sha256, version, status, created_at, updated_at
        FROM stored_files
        WHERE owner_id = ? AND campaign_id = ? AND status != 'deleted'
        ORDER BY created_at DESC`)
      .bind(ownerId, campaignId)
      .all<Record<string, unknown>>();
    return (result.results ?? []).map(storedFileFromRow);
  }

  async loadStoredFile(ownerId: string, campaignId: string, fileId: string): Promise<StoredFileRecord | null> {
    const db = await this.database();
    const row = await db
      .prepare(`SELECT id, campaign_id, owner_id, object_key, filename, content_type,
        size_bytes, checksum_sha256, version, status, created_at, updated_at
        FROM stored_files WHERE id = ? AND campaign_id = ? AND owner_id = ?`)
      .bind(fileId, campaignId, ownerId)
      .first<Record<string, unknown>>();
    return row ? storedFileFromRow(row) : null;
  }

  async createStoredFile(record: StoredFileRecord): Promise<void> {
    const db = await this.database();
    await db.prepare(`INSERT INTO stored_files
      (id, campaign_id, owner_id, object_key, filename, content_type, size_bytes,
       checksum_sha256, version, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(record.id, record.campaignId, record.ownerId, record.objectKey, record.filename,
        record.contentType, record.sizeBytes, record.checksumSha256, record.version,
        record.status, record.createdAt, record.updatedAt)
      .run();
  }

  async finalizeStoredFile(ownerId: string, campaignId: string, fileId: string): Promise<StoredFileRecord> {
    await this.updateStoredFileStatus(ownerId, campaignId, fileId, "available", "pending");
    const file = await this.loadStoredFile(ownerId, campaignId, fileId);
    if (!file) throw new Error("Stored file could not be finalized");
    return file;
  }

  async markStoredFileFailed(ownerId: string, campaignId: string, fileId: string): Promise<void> {
    await this.updateStoredFileStatus(ownerId, campaignId, fileId, "failed", "pending");
  }

  async beginStoredFileDeletion(ownerId: string, campaignId: string, fileId: string): Promise<void> {
    const db = await this.database();
    const result = await db.prepare(`UPDATE stored_files SET status = 'deleting', updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND campaign_id = ? AND owner_id = ? AND status != 'deleted'`)
      .bind(fileId, campaignId, ownerId)
      .run();
    if (Number(result.meta?.changes ?? 0) !== 1) {
      const file = await this.loadStoredFile(ownerId, campaignId, fileId);
      if (file?.status === "deleting" || file?.status === "deleted") return;
      throw new Error("Stored file deletion could not begin");
    }
  }

  async markStoredFileDeleted(ownerId: string, campaignId: string, fileId: string): Promise<void> {
    const db = await this.database();
    const result = await db.prepare(`UPDATE stored_files SET status = 'deleted', updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND campaign_id = ? AND owner_id = ? AND status = 'deleting'`)
      .bind(fileId, campaignId, ownerId)
      .run();
    if (Number(result.meta?.changes ?? 0) === 1) return;
    const file = await this.loadStoredFile(ownerId, campaignId, fileId);
    if (file?.status === "deleted") return;
    throw new Error("Stored file deletion could not be finalized");
  }

  private async updateStoredFileStatus(
    ownerId: string,
    campaignId: string,
    fileId: string,
    status: StoredFileRecord["status"],
    expectedStatus?: StoredFileRecord["status"],
  ) {
    const db = await this.database();
    const predicate = expectedStatus ? " AND status = ?" : "";
    const statement = db.prepare(`UPDATE stored_files SET status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND campaign_id = ? AND owner_id = ?${predicate}`);
    const result = await statement.bind(status, fileId, campaignId, ownerId, ...(expectedStatus ? [expectedStatus] : [])).run();
    if (Number(result.meta?.changes ?? 0) !== 1) throw new Error("Stored file state transition failed");
  }

  async checkHealth(): Promise<PersistenceHealth> {
    try {
      const db = await this.database();
      await db.prepare("SELECT state_version FROM campaigns LIMIT 1").first();
      return { ok: true };
    } catch {
      return { ok: false, code: "D1_SCHEMA_UNAVAILABLE" };
    }
  }
}

export class OwnerIdentityConflictError extends Error {
  readonly code = "OWNER_IDENTITY_CONFLICT";
}

function normalizedEvidence(actor: AuthenticatedActor): IdentityEvidence[] {
  if (actor.identityEvidence?.length) {
    return actor.identityEvidence.map((item) => ({
      ...item,
      value: item.kind === "verified_email" ? item.value.trim().toLowerCase() : item.value.trim(),
    }));
  }
  if (actor.source === "local_preview") {
    return [{ kind: "local_preview", value: actor.id, source: "local_preview" }];
  }
  return [{ kind: "verified_email", value: actor.email.trim().toLowerCase(), source: actor.source }];
}

function defaultOwnerId() {
  return `owner-${crypto.randomUUID()}`;
}

function storedFileFromRow(row: Record<string, unknown>): StoredFileRecord {
  return {
    id: String(row.id),
    campaignId: String(row.campaign_id),
    ownerId: String(row.owner_id),
    objectKey: String(row.object_key),
    filename: String(row.filename),
    contentType: String(row.content_type),
    sizeBytes: Number(row.size_bytes),
    checksumSha256: String(row.checksum_sha256),
    version: Number(row.version),
    status: String(row.status) as StoredFileRecord["status"],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export { MemoryPersistenceAdapter } from "./memory-persistence.ts";

async function databaseBinding(): Promise<D1DatabaseLike> {
  const runtime = await import("cloudflare:workers");
  const binding = (runtime.env as unknown as { DB?: D1DatabaseLike }).DB;
  if (!binding) throw new Error("Cloudflare D1 binding DB is unavailable");
  return binding;
}
