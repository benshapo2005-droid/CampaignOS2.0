import assert from "node:assert/strict";
import test from "node:test";

import {
  SitesHeaderAuthenticationAdapter,
  type AuthenticatedActor,
} from "../src/adapters/authentication.ts";
import { D1PersistenceAdapter } from "../src/adapters/persistence.ts";

function requestWithHeaders(headers: Record<string, string>) {
  return new Request("https://simulation-os.example.test", { headers });
}

test("authentication normalizes verified aliases without treating email as a permanent owner id", () => {
  const actor = new SitesHeaderAuthenticationAdapter().authenticate(
    requestWithHeaders({ "oai-authenticated-user-email": " Owner@Example.COM " }),
  );

  assert.ok(actor);
  assert.equal(actor.platformAccountId, null);
  assert.deepEqual(actor.identityEvidence, [
    {
      kind: "verified_email",
      value: "owner@example.com",
      source: "sites_header",
    },
  ]);
});

test("authentication preserves an optional immutable platform account as stronger evidence", () => {
  const actor = new SitesHeaderAuthenticationAdapter().authenticate(
    requestWithHeaders({
      "oai-authenticated-user-id": " account-123 ",
      "oai-authenticated-user-email": "owner@example.com",
    }),
  );

  assert.ok(actor);
  assert.equal(actor.platformAccountId, "account-123");
  assert.deepEqual(actor.identityEvidence.map(({ kind, value }) => ({ kind, value })), [
    { kind: "platform_account", value: "account-123" },
    { kind: "verified_email", value: "owner@example.com" },
  ]);
});

test("stable owner resolution claims all legacy owner columns in one bounded batch", async () => {
  const database = new OwnerClaimDatabase();
  const adapter = new D1PersistenceAdapter(
    database as unknown as ConstructorParameters<typeof D1PersistenceAdapter>[0],
    () => "owner-stable-1",
  );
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

  const owner = await adapter.resolveOwner(actor);

  assert.deepEqual(owner, {
    id: "owner-stable-1",
    matchedBy: "verified_email",
    migratedLegacyKeys: ["owner@example.com"],
  });
  assert.equal(database.batches.length, 1);
  assert.deepEqual(
    database.batches[0]!.filter((sql) => /^UPDATE/i.test(sql)).map((sql) => sql.match(/^UPDATE\s+(\w+)/i)?.[1]),
    ["campaigns", "campaign_secrets", "stored_files"],
  );
  assert.equal(database.sql.some((sql) => /\b(CREATE|ALTER|DROP|PRAGMA)\b/i.test(sql)), false);
});

test("an already claimed verified alias performs no repeated legacy-owner writes", async () => {
  const database = new ExistingOwnerDatabase();
  const adapter = new D1PersistenceAdapter(
    database as unknown as ConstructorParameters<typeof D1PersistenceAdapter>[0],
    () => "owner-unused",
  );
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

  const owner = await adapter.resolveOwner(actor);

  assert.equal(owner.id, "owner-stable-1");
  assert.deepEqual(owner.migratedLegacyKeys, []);
  assert.equal(database.batches.length, 0);
});

class OwnerClaimDatabase {
  readonly sql: string[] = [];
  readonly batches: string[][] = [];

  prepare(sql: string) {
    this.sql.push(sql);
    return new OwnerClaimStatement(sql);
  }

  async batch(statements: OwnerClaimStatement[]) {
    this.batches.push(statements.map((statement) => statement.sql));
    return statements.map(() => ({ success: true, meta: { changes: 1 } }));
  }
}

class OwnerClaimStatement {
  readonly sql: string;

  constructor(sql: string) {
    this.sql = sql.trim().replace(/\s+/g, " ");
  }

  bind() {
    return this;
  }

  async first(): Promise<unknown | null> {
    return null;
  }

  async all() {
    return { success: true, results: [], meta: { changes: 0 } };
  }

  async run() {
    return { success: true, meta: { changes: 1 } };
  }
}

class ExistingOwnerDatabase extends OwnerClaimDatabase {
  override prepare(sql: string) {
    this.sql.push(sql);
    return new ExistingOwnerStatement(sql);
  }
}

class ExistingOwnerStatement extends OwnerClaimStatement {
  override async first(): Promise<unknown | null> {
    return this.sql.includes("FROM owner_aliases") ? { owner_id: "owner-stable-1" } : null;
  }
}
