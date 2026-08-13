import assert from "node:assert/strict";
import test from "node:test";

import { D1PersistenceAdapter } from "../src/adapters/persistence.ts";
import * as persistenceAdapters from "../src/adapters/persistence.ts";
import { createCampaign } from "../src/kernel/index.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";

class RecordingDatabase {
  readonly sql: string[] = [];

  prepare(sql: string) {
    this.sql.push(sql);
    return new RecordingStatement(sql);
  }

  async batch(statements: RecordingStatement[]) {
    return statements.map(() => ({ success: true, meta: { changes: 0 } }));
  }
}

class RecordingStatement {
  private readonly sql: string;
  constructor(sql: string) { this.sql = sql; }
  bind() { return this; }
  async first() { return this.sql.includes("SELECT state_version") ? { state_version: 0 } : null; }
  async all() { return { success: true, results: [], meta: { changes: 0 } }; }
  async run() { return { success: true, meta: { changes: 0 } }; }
}

class MissingSchemaDatabase extends RecordingDatabase {
  override prepare(sql: string) {
    this.sql.push(sql);
    return new MissingSchemaStatement(sql);
  }
}

class MissingSchemaStatement extends RecordingStatement {
  override async first(): Promise<never> {
    throw new Error("no such table: campaigns");
  }
}

test("normal persistence calls never execute database schema DDL", async () => {
  const database = new RecordingDatabase();
  const adapter = new D1PersistenceAdapter(database as unknown as ConstructorParameters<typeof D1PersistenceAdapter>[0]);

  await adapter.listCampaigns("owner-1");

  assert.equal(database.sql.some((statement) => /\b(CREATE|ALTER|DROP|PRAGMA)\b/i.test(statement)), false);
});

test("health check reports a missing migration without attempting repair", async () => {
  const database = new MissingSchemaDatabase();
  const adapter = new D1PersistenceAdapter(database as unknown as ConstructorParameters<typeof D1PersistenceAdapter>[0]);

  const health = await adapter.checkHealth();

  assert.deepEqual(health, { ok: false, code: "D1_SCHEMA_UNAVAILABLE" });
  assert.equal(database.sql.some((statement) => /\bCREATE\b/i.test(statement)), false);
});

test("the replaceable memory adapter applies campaign and hidden-state saves atomically", async () => {
  const MemoryAdapter = (
    persistenceAdapters as unknown as {
      MemoryPersistenceAdapter?: new () => {
        resolveOwner(actor: { id: string; email: string; source: "sites_header" }): Promise<{ id: string }>;
        createCampaignBundle(ownerId: string, campaign: ReturnType<typeof campaignFixture>, hidden: Record<string, unknown>): Promise<void>;
        loadCampaign(ownerId: string, campaignId: string): Promise<ReturnType<typeof campaignFixture> | null>;
        loadHiddenGMState(ownerId: string, campaignId: string): Promise<Record<string, unknown> | null>;
        saveCampaignBundle(ownerId: string, campaign: ReturnType<typeof campaignFixture>, expectedVersion: number, hidden?: Record<string, unknown>): Promise<boolean>;
      };
    }
  ).MemoryPersistenceAdapter;
  assert.ok(MemoryAdapter, "MemoryPersistenceAdapter must be exported by the persistence boundary");
  const store = new MemoryAdapter();
  const campaign = campaignFixture();
  const owner = await store.resolveOwner({ id: "owner@example.com", email: "owner@example.com", source: "sites_header" });
  await store.createCampaignBundle(owner.id, campaign, { privateClocks: [] });

  const changed = structuredClone(campaign);
  changed.stateVersion = 2;
  const saved = await store.saveCampaignBundle(owner.id, changed, 99, { privateClocks: ["changed"] });

  assert.equal(saved, false);
  assert.equal((await store.loadCampaign(owner.id, campaign.campaignId))?.stateVersion, 0);
  assert.deepEqual(await store.loadHiddenGMState(owner.id, campaign.campaignId), { privateClocks: [] });
});

function campaignFixture() {
  return createCampaign({
    campaignId: "cmp-persistence-contract",
    pack: getScenarioPack("custom-sandbox"),
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
}
