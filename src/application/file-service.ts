import type { AuthenticatedActor } from "../adapters/authentication.ts";
import type { FileStorageAdapter } from "../adapters/file-storage.ts";
import type {
  PersistenceAdapter,
  StoredFileMetadata,
  StoredFileRecord,
} from "../adapters/persistence-types.ts";
import { CampaignNotFoundError } from "./errors.ts";

const MAX_FILE_BYTES = 25 * 1024 * 1024;

export type UploadFileCommand = {
  campaignId: string;
  filename: string;
  contentType: string;
  bytes: ArrayBuffer;
};

type FileServiceDependencies = {
  persistence: PersistenceAdapter;
  fileStorage: FileStorageAdapter;
};

export class FileApplicationService {
  private readonly dependencies: FileServiceDependencies;

  constructor(dependencies: FileServiceDependencies) {
    this.dependencies = dependencies;
  }

  async list(actor: AuthenticatedActor, campaignId: string): Promise<StoredFileMetadata[]> {
    const ownerId = await this.authorizeCampaign(actor, campaignId);
    const files = await this.dependencies.persistence.listStoredFiles(ownerId, campaignId);
    return files.map(publicMetadata);
  }

  async upload(actor: AuthenticatedActor, command: UploadFileCommand): Promise<StoredFileMetadata> {
    if (!command.filename.trim()) throw new Error("filename is required");
    if (command.bytes.byteLength === 0) throw new Error("File is empty");
    if (command.bytes.byteLength > MAX_FILE_BYTES) throw new Error("File exceeds the 25 MiB limit");
    const ownerId = await this.authorizeCampaign(actor, command.campaignId);
    const fileId = `file-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const record: StoredFileRecord = {
      id: fileId,
      campaignId: command.campaignId,
      ownerId,
      objectKey: `campaign-files/${ownerId}/${command.campaignId}/${fileId}`,
      filename: sanitizeFilename(command.filename),
      contentType: command.contentType.trim() || "application/octet-stream",
      sizeBytes: command.bytes.byteLength,
      checksumSha256: await sha256(command.bytes),
      version: 1,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    };
    await this.dependencies.persistence.createStoredFile(record);
    try {
      await this.dependencies.fileStorage.storeFile(record.objectKey, command.bytes, record.contentType);
    } catch (error) {
      await this.dependencies.persistence.markStoredFileFailed(ownerId, command.campaignId, fileId);
      throw error;
    }
    try {
      return publicMetadata(
        await this.dependencies.persistence.finalizeStoredFile(ownerId, command.campaignId, fileId),
      );
    } catch (error) {
      await this.dependencies.fileStorage.deleteFile(record.objectKey);
      try {
        await this.dependencies.persistence.markStoredFileFailed(ownerId, command.campaignId, fileId);
      } catch {
        // The original finalization failure remains the authoritative error.
      }
      throw error;
    }
  }

  async download(actor: AuthenticatedActor, campaignId: string, fileId: string) {
    const ownerId = await this.authorizeCampaign(actor, campaignId);
    const record = await this.dependencies.persistence.loadStoredFile(ownerId, campaignId, fileId);
    if (!record || record.status !== "available") throw new Error("Stored file not found");
    const object = await this.dependencies.fileStorage.loadFile(record.objectKey);
    if (!object) throw new Error("Stored file bytes are unavailable");
    return { metadata: publicMetadata(record), bytes: object.bytes };
  }

  async delete(actor: AuthenticatedActor, campaignId: string, fileId: string): Promise<void> {
    const ownerId = await this.authorizeCampaign(actor, campaignId);
    const record = await this.dependencies.persistence.loadStoredFile(ownerId, campaignId, fileId);
    if (!record) throw new Error("Stored file not found");
    if (record.status === "deleted") return;
    if (record.status !== "deleting") {
      await this.dependencies.persistence.beginStoredFileDeletion(ownerId, campaignId, fileId);
    }
    await this.dependencies.fileStorage.deleteFile(record.objectKey);
    await this.dependencies.persistence.markStoredFileDeleted(ownerId, campaignId, fileId);
  }

  private async authorizeCampaign(actor: AuthenticatedActor, campaignId: string) {
    const owner = await this.dependencies.persistence.resolveOwner(actor);
    const campaign = await this.dependencies.persistence.loadCampaign(owner.id, campaignId);
    if (!campaign) throw new CampaignNotFoundError("Campaign not found");
    return owner.id;
  }
}

function publicMetadata(record: StoredFileRecord): StoredFileMetadata {
  return structuredClone({
    id: record.id,
    campaignId: record.campaignId,
    filename: record.filename,
    contentType: record.contentType,
    sizeBytes: record.sizeBytes,
    checksumSha256: record.checksumSha256,
    version: record.version,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  });
}

function sanitizeFilename(value: string) {
  const normalized = value.trim().replace(/[\\/\u0000-\u001f\u007f]/g, "_");
  return normalized.slice(0, 180) || "file";
}

async function sha256(bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
