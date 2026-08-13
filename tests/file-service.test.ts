import assert from "node:assert/strict";
import test from "node:test";

import type { AuthenticatedActor } from "../src/adapters/authentication.ts";
import type { FileStorageAdapter, FileStorageHealth } from "../src/adapters/file-storage.ts";
import { MemoryPersistenceAdapter } from "../src/adapters/memory-persistence.ts";
import { FileApplicationService, FileStorageUnavailableError } from "../src/application/file-service.ts";
import { createCampaign } from "../src/kernel/index.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";

const actor: AuthenticatedActor = {
  id: "owner@example.com",
  email: "owner@example.com",
  displayName: "Owner",
  source: "sites_header",
  platformAccountId: null,
  identityEvidence: [
    { kind: "verified_email", value: "owner@example.com", source: "sites_header" },
  ],
};

test("upload finalizes metadata only after durable bytes are available", async () => {
  const { service, storage } = await fixture();
  const bytes = new TextEncoder().encode("briefing contents").buffer;

  const file = await service.upload(actor, {
    campaignId: "cmp-files",
    filename: "briefing.txt",
    contentType: "text/plain",
    bytes,
  });

  assert.equal(file.status, "available");
  assert.equal(file.version, 1);
  assert.match(file.checksumSha256, /^[a-f0-9]{64}$/);
  assert.equal(storage.objects.size, 1);
  const downloaded = await service.download(actor, "cmp-files", file.id);
  assert.equal(new TextDecoder().decode(downloaded.bytes), "briefing contents");
  assert.equal(downloaded.metadata.filename, "briefing.txt");
});

test("another owner cannot list, download, or delete campaign files", async () => {
  const { service } = await fixture();
  const file = await service.upload(actor, {
    campaignId: "cmp-files",
    filename: "briefing.txt",
    contentType: "text/plain",
    bytes: new TextEncoder().encode("private").buffer,
  });
  const otherActor: AuthenticatedActor = {
    ...actor,
    id: "other@example.com",
    email: "other@example.com",
    identityEvidence: [
      { kind: "verified_email", value: "other@example.com", source: "sites_header" },
    ],
  };

  await assert.rejects(() => service.list(otherActor, "cmp-files"), /Campaign not found/);
  await assert.rejects(() => service.download(otherActor, "cmp-files", file.id), /Campaign not found/);
  await assert.rejects(() => service.delete(otherActor, "cmp-files", file.id), /Campaign not found/);
});

test("a failed finalization compensates by deleting the R2 object", async () => {
  const persistence = new FinalizationFailurePersistence({ ownerIdFactory: () => "owner-files" });
  const storage = new MemoryFileStorage();
  await seed(persistence);
  const service = new FileApplicationService({ persistence, fileStorage: storage });

  await assert.rejects(
    () => service.upload(actor, {
      campaignId: "cmp-files",
      filename: "briefing.txt",
      contentType: "text/plain",
      bytes: new TextEncoder().encode("private").buffer,
    }),
    /finalize/i,
  );
  assert.equal(storage.objects.size, 0);
});

test("an interrupted R2 deletion is durably marked and retry-recoverable", async () => {
  const persistence = new DeletionFinalizationFailurePersistence({ ownerIdFactory: () => "owner-files" });
  const storage = new MemoryFileStorage();
  await seed(persistence);
  const service = new FileApplicationService({ persistence, fileStorage: storage });
  const file = await service.upload(actor, {
    campaignId: "cmp-files",
    filename: "briefing.txt",
    contentType: "text/plain",
    bytes: new TextEncoder().encode("private").buffer,
  });

  await assert.rejects(() => service.delete(actor, "cmp-files", file.id), FileStorageUnavailableError);
  assert.equal(storage.objects.size, 0);
  assert.equal((await service.list(actor, "cmp-files"))[0]?.status, "deleting");
  assert.equal((await persistence.loadStoredFile("owner-files", "cmp-files", file.id))?.status, "deleting");

  await service.delete(actor, "cmp-files", file.id);
  assert.equal((await persistence.loadStoredFile("owner-files", "cmp-files", file.id))?.status, "deleted");
});

test("a lost successful deletion response is idempotent on retry", async () => {
  const persistence = new LostDeletionResponsePersistence({ ownerIdFactory: () => "owner-files" });
  const storage = new MemoryFileStorage();
  await seed(persistence);
  const service = new FileApplicationService({ persistence, fileStorage: storage });
  const file = await service.upload(actor, {
    campaignId: "cmp-files",
    filename: "briefing.txt",
    contentType: "text/plain",
    bytes: new TextEncoder().encode("private").buffer,
  });

  await assert.rejects(() => service.delete(actor, "cmp-files", file.id), FileStorageUnavailableError);
  await service.delete(actor, "cmp-files", file.id);
  assert.equal((await persistence.loadStoredFile("owner-files", "cmp-files", file.id))?.status, "deleted");
});

class MemoryFileStorage implements FileStorageAdapter {
  readonly objects = new Map<string, { bytes: ArrayBuffer; contentType: string }>();

  async storeFile(key: string, bytes: ArrayBuffer, contentType: string) {
    this.objects.set(key, { bytes: bytes.slice(0), contentType });
  }

  async loadFile(key: string) {
    const object = this.objects.get(key);
    return object ? { bytes: object.bytes.slice(0), contentType: object.contentType } : null;
  }

  async deleteFile(key: string) {
    this.objects.delete(key);
  }

  async checkHealth(): Promise<FileStorageHealth> {
    return { ok: true };
  }
}

class FinalizationFailurePersistence extends MemoryPersistenceAdapter {
  override async finalizeStoredFile(): Promise<never> {
    throw new Error("Could not finalize file metadata");
  }
}

class DeletionFinalizationFailurePersistence extends MemoryPersistenceAdapter {
  private failNextDeletionFinalization = true;

  override async markStoredFileDeleted(ownerId: string, campaignId: string, fileId: string): Promise<void> {
    if (this.failNextDeletionFinalization) {
      this.failNextDeletionFinalization = false;
      throw new Error("metadata deletion interrupted");
    }
    return super.markStoredFileDeleted(ownerId, campaignId, fileId);
  }
}

class LostDeletionResponsePersistence extends MemoryPersistenceAdapter {
  private loseNextResponse = true;

  override async markStoredFileDeleted(ownerId: string, campaignId: string, fileId: string): Promise<void> {
    await super.markStoredFileDeleted(ownerId, campaignId, fileId);
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      throw new Error("response lost after deletion");
    }
  }
}

async function fixture() {
  let ownerIndex = 0;
  const persistence = new MemoryPersistenceAdapter({
    ownerIdFactory: () => (ownerIndex++ === 0 ? "owner-files" : `owner-other-${ownerIndex}`),
  });
  const storage = new MemoryFileStorage();
  await seed(persistence);
  return {
    service: new FileApplicationService({ persistence, fileStorage: storage }),
    storage,
  };
}

async function seed(persistence: MemoryPersistenceAdapter) {
  const owner = await persistence.resolveOwner(actor);
  const campaign = createCampaign({
    campaignId: "cmp-files",
    pack: getScenarioPack("custom-sandbox"),
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
  await persistence.createCampaignBundle(owner.id, campaign, {});
}
