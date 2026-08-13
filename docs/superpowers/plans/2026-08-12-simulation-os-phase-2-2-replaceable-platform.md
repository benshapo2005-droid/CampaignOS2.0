# Simulation OS Phase 2.2 Replaceable Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the approved Phase 2.2 Replaceable Platform release without changing the scenario-agnostic product model or orphaning any Phase 1 campaign.

**Architecture:** D1 remains the authoritative structured store and R2 remains the binary store, both behind application-owned ports. A stable internal owner ID and verified alias table replace email-as-primary-identity, generic behavior moves behind typed registries and domain services, and file operations run through an ownership-checked application service. Campaign schema remains version 1 because this release changes relational storage and code boundaries, not the persisted `CampaignState` shape.

**Tech Stack:** TypeScript 5.9, React 19, Vinext/Next route handlers, Cloudflare D1 and R2, Drizzle migrations, Node test runner, Sites owner-only hosting.

## Global Constraints

- Preserve all existing Phase 1 and Phase 2.1 campaigns and keep the current deployment available until the release gate passes.
- Scenario Packs remain declarative data and may not provide executable handlers, persistence calls, or client components.
- The browser never receives authoritative campaign internals or hidden GM values.
- Consequential actions remain state-versioned, explicitly committed, and idempotent.
- D1 migrations are the only production relational schema authority; request paths execute no DDL.
- R2 bytes remain server-only and every list, download, upload, and delete operation requires an authenticated owner and campaign check.
- Sites currently supplies a verified email header but does not document an immutable account ID. Store a stable internal owner ID, keep email as a verified alias, isolate local preview identity, and disclose the residual cross-email limitation.
- Health checks are read-only and may not create tables, files, or sentinel objects.
- No engine schema increment is permitted unless a task changes persisted `CampaignState`.
- All behavior changes follow RED, GREEN, REFACTOR and end with a focused commit.

---

## File Structure

### Ownership and persistence

- `src/adapters/authentication.ts`: normalized trusted identity evidence only; no database ownership decision.
- `src/adapters/persistence-types.ts`: owner, campaign, file metadata, and health port types.
- `src/adapters/persistence.ts`: D1 implementation plus compatibility exports.
- `src/adapters/memory-persistence.ts`: replaceable in-memory implementation of the same port.
- `db/schema.ts`: `owners`, `owner_aliases`, and versioned `stored_files` schema.
- `drizzle/0002_phase_2_2_replaceable_platform.sql`: forward-only relational migration and legacy ownership indexes.
- `tests/support/persistence-adapter-contract.ts`: reusable behavioral contract suite.

### Registries and domain services

- `src/registries/action-handlers.ts`: typed metadata, executor, and event type for every generic handler.
- `src/registries/action-validators.ts`: typed command-validator registry.
- `src/registries/prerequisites.ts`: fail-closed prerequisite registry.
- `src/rules/authority.ts`: typed authority function registry with parameter parsing.
- `src/domain/calendar-service.ts`: schedule, reschedule, cancel, and conduct transitions.
- `src/domain/dependency-service.ts`: create, cancel, and trusted resolve transitions.
- `src/kernel/actions.ts`: action pipeline only; no domain switch.

### File application boundary and UI

- `src/adapters/file-storage.ts`: R2 put/get/delete and read-only health port.
- `src/application/file-service.ts`: ownership-checked metadata and blob lifecycle orchestration.
- `app/api/files/route.ts`: authenticated multipart upload, list, download, and delete transport.
- `src/client/files-api.ts`: browser transport for file metadata and bytes.
- `app/components/simulation/modules/FilesModule.tsx`: real upload/list/download/delete surface.

### Capability and architecture records

- `src/application/capabilities.ts`: asynchronous report assembled from adapter health.
- `src/projections/types.ts`: explicit structured capability report.
- `app/components/simulation/developer/DeveloperMode.tsx`: active/degraded/unavailable states and identity limitation.
- `docs/architecture-decisions.md`: registry, projection, owner migration, and file lifecycle ADRs.

---

### Task 1: Stable internal ownership and legacy-email claiming

**Files:**
- Modify: `src/adapters/authentication.ts`
- Create: `src/adapters/persistence-types.ts`
- Modify: `src/adapters/persistence.ts`
- Modify: `db/schema.ts`
- Create: `drizzle/0002_phase_2_2_replaceable_platform.sql`
- Modify: `drizzle/meta/_journal.json`
- Test: `tests/owner-identity.test.ts`
- Test: `tests/persistence-contract.test.ts`

**Interfaces:**
- Consumes: trusted `oai-authenticated-user-email` and optional future `oai-authenticated-user-id` headers.
- Produces: `AuthenticatedActor.identityEvidence`, `PersistenceAdapter.resolveOwner(actor): Promise<ResolvedOwner>`, and stable `ResolvedOwner.id` values used by every application operation.

- [ ] **Step 1: Write the failing authentication and ownership tests**

```ts
test("authentication normalizes verified aliases without treating email as a permanent owner id", () => {
  const actor = adapter.authenticate(requestWithHeaders({
    "oai-authenticated-user-email": "Owner@Example.com",
  }))!;
  assert.deepEqual(actor.identityEvidence, [
    { kind: "verified_email", value: "owner@example.com", source: "sites_header" },
  ]);
  assert.equal(actor.platformAccountId, null);
});

test("first stable-owner resolution atomically claims legacy email rows", async () => {
  const store = new MemoryPersistenceAdapter({ idFactory: () => "owner-stable-1" });
  store.seedLegacyCampaign("owner@example.com", campaignFixture());
  const owner = await store.resolveOwner(sitesActor("owner@example.com"));
  assert.equal(owner.id, "owner-stable-1");
  assert.ok(await store.loadCampaign(owner.id, "cmp-legacy"));
  assert.equal(await store.loadCampaign("owner@example.com", "cmp-legacy"), null);
});
```

- [ ] **Step 2: Run the focused tests and verify RED**

Run: `npm run test:unit -- tests/owner-identity.test.ts tests/persistence-contract.test.ts`

Expected: FAIL because identity evidence, owner resolution, and the stable-owner tables do not exist.

- [ ] **Step 3: Implement normalized identity evidence and D1 owner resolution**

```ts
export type AuthenticatedActor = {
  id: string;
  email: string;
  displayName: string;
  source: "sites_header" | "local_preview";
  platformAccountId: string | null;
  identityEvidence: Array<{
    kind: "platform_account" | "verified_email" | "local_preview";
    value: string;
    source: "sites_header" | "local_preview";
  }>;
};

export type ResolvedOwner = {
  id: string;
  matchedBy: "platform_account" | "verified_email" | "local_preview";
  migratedLegacyKeys: string[];
};
```

`resolveOwner` must query aliases first, fail on aliases split across owners, create one internal owner when no alias exists, then execute one bounded D1 batch that inserts aliases and changes matching `campaigns`, `campaign_secrets`, and `stored_files` owner IDs. Local preview uses a distinct `local_preview` alias and never claims a Sites email row.

- [ ] **Step 4: Add the forward-only D1 migration**

```sql
CREATE TABLE `owners` (
  `id` text PRIMARY KEY NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE TABLE `owner_aliases` (
  `owner_id` text NOT NULL,
  `kind` text NOT NULL,
  `alias_value` text NOT NULL,
  `source` text NOT NULL,
  `verified_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`kind`, `alias_value`)
);
CREATE INDEX `owner_aliases_owner_idx` ON `owner_aliases` (`owner_id`);
```

The migration must not rewrite campaign rows eagerly; the controlled first-access claim handles legacy keys with authenticated evidence.

- [ ] **Step 5: Run focused tests and the DDL guard**

Run: `npm run test:unit -- tests/owner-identity.test.ts tests/persistence-contract.test.ts`

Expected: PASS, including the existing assertion that normal calls execute no `CREATE`, `ALTER`, `DROP`, or `PRAGMA` statement.

- [ ] **Step 6: Commit**

```bash
git add src/adapters/authentication.ts src/adapters/persistence-types.ts src/adapters/persistence.ts db/schema.ts drizzle tests/owner-identity.test.ts tests/persistence-contract.test.ts
git commit -m "feat: add stable owner identity migration"
```

### Task 2: Atomic persistence contract and in-memory adapter parity

**Files:**
- Modify: `src/adapters/persistence-types.ts`
- Modify: `src/adapters/persistence.ts`
- Create: `src/adapters/memory-persistence.ts`
- Create: `tests/support/persistence-adapter-contract.ts`
- Modify: `tests/persistence-contract.test.ts`
- Modify: `tests/application-service.test.ts`

**Interfaces:**
- Consumes: `ResolvedOwner.id` from Task 1.
- Produces: `PersistenceAdapter.createCampaignBundle`, `saveCampaignBundle`, and reusable contract tests executed against D1 and memory implementations.

- [ ] **Step 1: Write the failing shared contract tests**

```ts
export function persistenceAdapterContract(
  name: string,
  makeAdapter: () => Promise<PersistenceAdapter>,
) {
  test(`${name}: creates campaign and hidden state as one bundle`, async () => {
    const store = await makeAdapter();
    await store.createCampaignBundle("owner-1", campaignFixture(), { privateClocks: [] });
    assert.ok(await store.loadCampaign("owner-1", "cmp-contract"));
    assert.deepEqual(await store.loadHiddenGMState("owner-1", "cmp-contract"), { privateClocks: [] });
  });

  test(`${name}: rejects a stale bundle save without changing either layer`, async () => {
    const store = await seededAdapter(makeAdapter);
    const stale = changedCampaign(2);
    const saved = await store.saveCampaignBundle("owner-1", stale, 99, { privateClocks: ["changed"] });
    assert.equal(saved, false);
    assert.equal((await store.loadCampaign("owner-1", "cmp-contract"))!.stateVersion, 0);
    assert.deepEqual(await store.loadHiddenGMState("owner-1", "cmp-contract"), { privateClocks: [] });
  });
}
```

- [ ] **Step 2: Run the contract and verify RED**

Run: `npm run test:unit -- tests/persistence-contract.test.ts tests/application-service.test.ts`

Expected: FAIL because bundle methods and the production memory adapter do not exist.

- [ ] **Step 3: Implement bounded atomic bundle methods**

```ts
export interface PersistenceAdapter {
  resolveOwner(actor: AuthenticatedActor): Promise<ResolvedOwner>;
  listCampaigns(ownerId: string): Promise<CampaignSummary[]>;
  loadCampaign(ownerId: string, campaignId: string): Promise<CampaignState | null>;
  createCampaignBundle(ownerId: string, campaign: CampaignState, hidden: Record<string, unknown>): Promise<void>;
  saveCampaignBundle(ownerId: string, campaign: CampaignState, expectedVersion: number, hidden?: Record<string, unknown>): Promise<boolean>;
  loadHiddenGMState(ownerId: string, campaignId: string): Promise<Record<string, unknown> | null>;
  checkHealth(): Promise<PersistenceHealth>;
}
```

For D1, use `batch` for create and for saves that include hidden state. Guard the hidden update with the same owner, campaign, and expected state-version predicate as the campaign update. For memory, clone on every read and write and apply both values only after the version predicate succeeds.

- [ ] **Step 4: Resolve owners once at every application-service entry point**

Replace direct `actor.id` persistence calls with `const owner = await this.persistence.resolveOwner(actor)` and pass `owner.id`. Preserve optimistic replay recovery and hidden-state allowlisting.

- [ ] **Step 5: Run contract, application, and API tests**

Run: `npm run test:unit -- tests/persistence-contract.test.ts tests/application-service.test.ts tests/api-contract.test.ts`

Expected: PASS for both adapter implementations and existing replay behavior.

- [ ] **Step 6: Commit**

```bash
git add src/adapters/persistence-types.ts src/adapters/persistence.ts src/adapters/memory-persistence.ts src/application/simulation-service.ts tests/support/persistence-adapter-contract.ts tests/persistence-contract.test.ts tests/application-service.test.ts
git commit -m "refactor: enforce replaceable atomic persistence"
```

### Task 3: Typed handler, validator, authority, and prerequisite registries

**Files:**
- Create: `src/registries/action-handlers.ts`
- Create: `src/registries/action-validators.ts`
- Create: `src/registries/prerequisites.ts`
- Modify: `src/registries/actions.ts`
- Modify: `src/rules/action-validation.ts`
- Modify: `src/rules/authority.ts`
- Modify: `src/rules/types.ts`
- Modify: `src/kernel/actions.ts`
- Modify: `src/scenario/types.ts`
- Test: `tests/registry-extension.test.ts`
- Modify: `tests/action-contract.test.ts`

**Interfaces:**
- Consumes: existing deterministic domain-service methods.
- Produces: `actionHandlerRegistry.resolve(id)`, `actionValidatorRegistry.evaluate(id, context)`, `authorityRuleRegistry.evaluate(id, context)`, and `prerequisiteRuleRegistry.evaluate(ids, context)`.

- [ ] **Step 1: Write failing registry-extension tests**

```ts
test("a registered action executes without a kernel switch edit", () => {
  const registry = createActionHandlerRegistry({
    testHandler: handlerDefinition({
      consequential: true,
      eventType: "test.committed",
      execute: (campaign) => mutation([], [], { campaignId: campaign.campaignId }),
    }),
  });
  assert.equal(registry.resolve("testHandler").eventType, "test.committed");
});

test("unknown authority, validator, and prerequisite rules fail closed", () => {
  assert.equal(authorityRuleRegistry.evaluate("missing", context), false);
  assert.throws(() => actionValidatorRegistry.evaluate("missing", validationContext));
  assert.throws(() => prerequisiteRuleRegistry.evaluate(["missing"], prerequisiteContext));
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:unit -- tests/registry-extension.test.ts tests/action-contract.test.ts`

Expected: FAIL because executable typed registries are not exported.

- [ ] **Step 3: Implement the registries and replace both kernel switches**

```ts
export type RegisteredActionHandler = GenericActionMetadata & {
  eventType: string;
  execute?: (
    campaign: CampaignState,
    request: CommitRequest,
    eventId: string,
  ) => DomainMutationResult;
};
```

Each existing preparation and consequential handler gets one entry. `commitAction` resolves the entry, validates through the validator registry, calls `execute`, and uses the entry's `eventType`. Remove `applyHandler` and `eventTypeFor` from the kernel. Parse parameterized authority rules once, then dispatch through a `Record<AuthorityRuleId, AuthorityRule>` rather than a switch.

- [ ] **Step 4: Add explicit prerequisite metadata**

Add `prerequisiteRules?: string[]` to `ScenarioAction`, `prerequisiteRuleIds: string[]` to `ResolvedActionDefinition`, and evaluate the IDs before mutation. Register generic `recordExists`, `noActiveScene`, `activeScene`, and `dependencyPending` rules with literal argument parsing.

- [ ] **Step 5: Run all action, kernel, validation, and pack tests**

Run: `npm run test:unit -- tests/registry-extension.test.ts tests/action-contract.test.ts tests/kernel.test.ts tests/validation.test.ts`

Expected: PASS across all four installed Scenario Packs with no scenario-specific core branch.

- [ ] **Step 6: Commit**

```bash
git add src/registries src/rules src/kernel/actions.ts src/scenario/types.ts tests/registry-extension.test.ts tests/action-contract.test.ts
git commit -m "refactor: execute generic actions through typed registries"
```

### Task 4: Calendar and Dependency domain services

**Files:**
- Create: `src/domain/calendar-service.ts`
- Create: `src/domain/dependency-service.ts`
- Modify: `src/registries/action-handlers.ts`
- Modify: `src/registries/actions.ts`
- Modify: `src/registries/preparation.ts`
- Modify: `src/client/types.ts`
- Modify: `app/components/simulation/preparation/PreparationPanel.tsx`
- Modify: `app/components/simulation/SimulationApp.tsx`
- Test: `tests/calendar-dependency-services.test.ts`
- Modify: `tests/action-contract.test.ts`

**Interfaces:**
- Consumes: `CampaignState.records.calendar`, `CampaignState.dependencies`, canonical commit pipeline.
- Produces: core generic actions `core.schedule_event`, `core.request_dependency`, and `core.cancel_dependency` without pack-specific logic.

- [ ] **Step 1: Write failing service transition tests**

```ts
test("scheduling creates a committed event but does not conduct it", () => {
  const mutation = calendar.schedule(campaign, request({
    title: "Review meeting",
    startAt: "2030-01-02T14:00:00.000Z",
    endAt: "2030-01-02T14:30:00.000Z",
    location: "Conference room",
  }));
  assert.equal(campaign.records.calendar.at(-1)!.status, "scheduled");
  assert.equal(campaign.records.interactions.length, 0);
  assert.deepEqual(mutation.createdIds, [campaign.records.calendar.at(-1)!.id]);
});

test("browser cancellation cannot resolve an external dependency", () => {
  const dependency = dependencies.create(campaign, requestPayload, "evt-source");
  dependencies.cancel(campaign, dependency.id);
  assert.equal(campaign.dependencies.at(-1)!.status, "cancelled");
  assert.throws(() => dependencies.resolve(campaign, dependency.id, resolution, { trusted: false }));
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:unit -- tests/calendar-dependency-services.test.ts`

Expected: FAIL because the two services do not exist.

- [ ] **Step 3: Implement deterministic services and registry entries**

Calendar validates ISO timestamps and `endAt > startAt`; schedule creates only a calendar record. Dependency create supports every existing generic dependency type, cancel affects only pending dependencies, and `resolve` requires a trusted server capability. Add handler definitions and canonical event types in the action-handler registry.

- [ ] **Step 4: Expose schedule and request preparations without automatic conduct or resolution**

Extend preparation kinds with `calendar` and `dependency`. Add real form fields for title, start/end, location, dependency type, requested-from, and due time. Consequential commit still requires the existing confirmation surface.

- [ ] **Step 5: Run service, action, UI contract, and full unit tests**

Run: `npm run test:unit -- tests/calendar-dependency-services.test.ts tests/action-contract.test.ts tests/product-controls.test.mjs`

Expected: PASS; scheduling never produces an interaction and browser actions cannot resolve an external result.

- [ ] **Step 6: Commit**

```bash
git add src/domain/calendar-service.ts src/domain/dependency-service.ts src/registries src/client/types.ts app/components/simulation tests/calendar-dependency-services.test.ts tests/action-contract.test.ts
git commit -m "feat: add generic calendar and dependency services"
```

### Task 5: Durable file metadata and authorized R2 lifecycle

**Files:**
- Modify: `src/adapters/persistence-types.ts`
- Modify: `src/adapters/persistence.ts`
- Modify: `src/adapters/memory-persistence.ts`
- Modify: `src/adapters/file-storage.ts`
- Create: `src/application/file-service.ts`
- Create: `app/api/files/route.ts`
- Create: `tests/file-service.test.ts`
- Create: `tests/file-api-contract.test.ts`

**Interfaces:**
- Consumes: stable owner resolution, D1 `stored_files`, R2 `BUCKET` binding.
- Produces: `FileApplicationService.list/upload/download/delete`, authorized byte retrieval, and idempotent deletion.

- [ ] **Step 1: Write failing lifecycle and authorization tests**

```ts
test("upload stores bytes under an opaque owner-scoped key and finalizes metadata", async () => {
  const file = await service.upload(actor, {
    campaignId: "cmp-files",
    filename: "briefing.pdf",
    contentType: "application/pdf",
    bytes: pdfFixture,
  });
  assert.equal(file.status, "available");
  assert.equal(file.version, 1);
  assert.match(file.checksumSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(await service.download(actor, "cmp-files", file.id), {
    metadata: file,
    bytes: pdfFixture.buffer,
  });
});

test("another owner cannot list, download, or delete a campaign file", async () => {
  await assert.rejects(() => service.download(otherActor, "cmp-files", fileId), CampaignNotFoundError);
  await assert.rejects(() => service.delete(otherActor, "cmp-files", fileId), CampaignNotFoundError);
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:unit -- tests/file-service.test.ts tests/file-api-contract.test.ts`

Expected: FAIL because metadata lifecycle methods and the file application service do not exist.

- [ ] **Step 3: Implement metadata lifecycle and R2 compensation**

```ts
export type StoredFileMetadata = {
  id: string;
  campaignId: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
  version: number;
  status: "pending" | "available" | "failed" | "deleted";
  createdAt: string;
  updatedAt: string;
};
```

Upload order: authorize campaign, create pending metadata, write R2, finalize metadata. If R2 write fails, mark failed. If finalization fails after R2 succeeds, delete the object before returning failure. Download loads metadata through owner/campaign predicates before touching R2. Delete removes the object idempotently and then marks metadata deleted.

- [ ] **Step 4: Add authenticated route handlers**

`POST` accepts multipart `campaignId` plus one file and rejects empty or over-25-MiB payloads. `GET ?campaignId=` lists metadata; `GET ?campaignId=&fileId=` returns authorized bytes with safe `Content-Disposition`; `DELETE` accepts `{ campaignId, fileId }`. Route code only parses transport input and delegates to the file service.

- [ ] **Step 5: Run file, persistence, API, and authorization tests**

Run: `npm run test:unit -- tests/file-service.test.ts tests/file-api-contract.test.ts tests/persistence-contract.test.ts tests/api-contract.test.ts`

Expected: PASS, including no R2 access before ownership validation.

- [ ] **Step 6: Commit**

```bash
git add src/adapters src/application/file-service.ts app/api/files/route.ts db/schema.ts drizzle tests/file-service.test.ts tests/file-api-contract.test.ts tests/persistence-contract.test.ts
git commit -m "feat: add authorized durable file lifecycle"
```

### Task 6: Files UI and typed module-renderer boundary

**Files:**
- Create: `src/client/files-api.ts`
- Create: `app/components/simulation/modules/types.ts`
- Create: `app/components/simulation/modules/FilesModule.tsx`
- Create: `app/components/simulation/modules/registry.tsx`
- Modify: `app/components/simulation/SimulationApp.tsx`
- Modify: `app/globals.css`
- Test: `tests/file-ui-contract.test.mjs`
- Modify: `tests/module-registry.test.ts`

**Interfaces:**
- Consumes: `/api/files` and `ModuleRendererId`.
- Produces: actual module component registry plus usable upload, refresh, download, retry, and delete controls.

- [ ] **Step 1: Write failing rendered-control and registry tests**

```ts
test("module registry resolves every installed pack renderer to a component", () => {
  for (const pack of scenarioPacks) {
    for (const module of pack.modules) assert.ok(resolveModuleRenderer(module.renderer));
  }
});
```

The HTML contract must assert that Files exposes an enabled file input, upload button, download link, lifecycle status, and delete confirmation copy.

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:unit -- tests/module-registry.test.ts && node --test tests/file-ui-contract.test.mjs`

Expected: FAIL because Files currently says upload is deferred and the component map is local to `SimulationApp.tsx`.

- [ ] **Step 3: Implement the file client and Files module**

Keep selected file bytes only in the browser until Upload. Display server metadata, 25-MiB limit, lifecycle state, and explicit failure. Downloads use the authorized route; deletion requires a browser confirmation and then refreshes the metadata list.

- [ ] **Step 4: Move the module component map into a typed registry**

Export `moduleRendererRegistry: Record<ModuleRendererId, React.ComponentType<ModuleComponentProps>>` and `resolveModuleRenderer(renderer: string)`. The pack still supplies only a renderer ID. Unknown values resolve to the generic component.

- [ ] **Step 5: Run UI contracts, typecheck, and production build**

Run: `npm run test:unit -- tests/module-registry.test.ts && node --test tests/file-ui-contract.test.mjs && npm run typecheck && npm run build`

Expected: PASS with no deferred-upload claim and no client import of Cloudflare bindings.

- [ ] **Step 6: Commit**

```bash
git add src/client/files-api.ts app/components/simulation/modules app/components/simulation/SimulationApp.tsx app/globals.css tests/file-ui-contract.test.mjs tests/module-registry.test.ts
git commit -m "feat: expose files through the module registry"
```

### Task 7: Read-only capability health and honest Developer Mode

**Files:**
- Modify: `src/adapters/file-storage.ts`
- Modify: `src/application/capabilities.ts`
- Modify: `src/application/simulation-service.ts`
- Modify: `src/projections/types.ts`
- Modify: `app/components/simulation/developer/DeveloperMode.tsx`
- Modify: `app/components/simulation/SimulationApp.tsx`
- Test: `tests/capability-health.test.ts`
- Modify: `tests/persistence-contract.test.ts`

**Interfaces:**
- Consumes: `PersistenceAdapter.checkHealth()` and `FileStorageAdapter.checkHealth()`.
- Produces: structured `CapabilityReport` with `active | degraded | unavailable`, checked timestamp, durability, mutation-free evidence, and identity portability limitation.

- [ ] **Step 1: Write failing non-mutation health tests**

```ts
test("R2 health uses head only and never writes a sentinel", async () => {
  const bucket = new RecordingBucket();
  const health = await new R2FileStorageAdapter(bucket).checkHealth();
  assert.equal(health.ok, true);
  assert.deepEqual(bucket.calls, ["head:health/read-only-probe"]);
});

test("capability report marks cross-email ownership as degraded without an immutable platform id", async () => {
  const report = await buildCapabilityReport(localOrEmailOnlyActor, healthyAdapters);
  assert.equal(report.authentication.level, "degraded");
  assert.match(String(report.authentication.limitation), /email/i);
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:unit -- tests/capability-health.test.ts tests/persistence-contract.test.ts`

Expected: FAIL because the current capability report is static and R2 has no health method.

- [ ] **Step 3: Implement asynchronous read-only health composition**

Use D1 `SELECT`, R2 `head` on an absent opaque key, binding checks, and static scheduler/AI capability declarations. Catch adapter errors and return sanitized codes. Never expose exception messages, bucket names, table contents, credentials, or hidden prompts.

- [ ] **Step 4: Render status levels and limitations in Developer Mode**

Display adapter, status, last checked time, durability/background capability, and limitations. State clearly that stable internal ownership protects the current verified alias but a future email change cannot be linked automatically until Sites provides an immutable account ID or an administrator verifies another alias.

- [ ] **Step 5: Run capability, projection, browser-boundary, and UI tests**

Run: `npm run test:unit -- tests/capability-health.test.ts tests/projection.test.ts && node --test tests/client-boundary.test.mjs tests/product-controls.test.mjs`

Expected: PASS with no hidden values or secrets in either capability surface.

- [ ] **Step 6: Commit**

```bash
git add src/adapters/file-storage.ts src/application/capabilities.ts src/application/simulation-service.ts src/projections/types.ts app/components/simulation tests/capability-health.test.ts tests/persistence-contract.test.ts
git commit -m "feat: report read-only platform health"
```

### Task 8: ADRs, migration rehearsal, and release gate

**Files:**
- Modify: `docs/architecture-decisions.md`
- Modify: `docs/action-extension-guide.md`
- Modify: `docs/campaign-schema-policy.md`
- Modify: `README.md`
- Modify: `tests/documentation-contract.test.mjs`

**Interfaces:**
- Consumes: all Phase 2.2 implementation contracts.
- Produces: durable extension, projection, ownership, file-lifecycle, rollback, and operator guidance.

- [ ] **Step 1: Update the architecture records**

Add:

- ADR-013: one executable handler registry entry owns metadata, executor, and canonical event type;
- ADR-014: stable internal owner IDs plus verified aliases and controlled legacy claim;
- ADR-015: R2 bytes plus D1 lifecycle metadata and server-authorized retrieval;
- ADR-016: health probes are read-only and sanitized;
- an ADR-008 addendum confirming state projections remain unchanged by the new storage metadata.

- [ ] **Step 2: Document the extension path with a concrete generic example**

The guide must name the exact registry entry, service method, Scenario Pack declaration, tests, and migration decision for adding one new handler. It must explicitly prohibit kernel, route, and UI switch additions.

- [ ] **Step 3: Rehearse migration and rollback**

Run the 0000, 0001, and 0002 SQL migrations against a fresh local D1 database, seed one legacy-email campaign, resolve its owner, and confirm campaign plus secret ownership move together. Preserve a JSON export before the claim rehearsal. Rollback is application rollback only: the additive tables and columns remain compatible with Phase 2.1 until the new app is redeployed.

- [ ] **Step 4: Run the complete release gate**

Run: `npm test && npm run lint && npm run validate:artifact`

Expected: every TypeScript test, browser contract, typecheck, production build, lint, and artifact validation passes with clean output.

- [ ] **Step 5: Inspect the responsive preview**

Verify start, campaign shell, Calendar preparation, Files upload/list/download/delete, and Developer Mode at desktop and phone widths. Confirm every visible control either works or explains why it is unavailable.

- [ ] **Step 6: Create the owner-only Sites checkpoint and verify deployment health**

Checkpoint the existing project, preserve the owner-only access policy, monitor the returned deployment to terminal success, and open the deployed site for a final smoke check.

- [ ] **Step 7: Commit documentation and release metadata**

```bash
git add docs README.md tests/documentation-contract.test.mjs
git commit -m "docs: record replaceable platform decisions"
```

---

## Self-Review

### Spec coverage

- Six domain services: Tasks 3 and 4 preserve Correspondence, Document, Scene, and Task and add Calendar and Dependency.
- Typed registries: Tasks 3 and 6 cover handlers, validators, authority, prerequisites, migrations, and module renderers; the existing typed migration registry remains the campaign migration authority.
- Stable ownership and aliases: Task 1.
- Atomic campaign/hidden persistence and replacement adapter parity: Task 2.
- Durable file metadata plus authorized R2 retrieval: Tasks 5 and 6.
- Non-mutating capability health: Task 7.
- ADRs: Task 8.
- HTTP route domain-mutation prohibition: Tasks 3 and 5 keep routes transport-only.
- Existing ownership migration and local-preview isolation: Task 1.

### Placeholder scan

Every task names concrete files, interfaces, test commands, implementation behavior, and acceptance output.

### Type consistency

`AuthenticatedActor` produces identity evidence; `PersistenceAdapter.resolveOwner` produces `ResolvedOwner`; all persistence methods consume `ResolvedOwner.id`. File metadata types are owned by `persistence-types.ts` and reused by persistence, application, route, client, and UI layers. Action definitions resolve handler, validator, authority, and prerequisite IDs before the kernel calls their registries.
