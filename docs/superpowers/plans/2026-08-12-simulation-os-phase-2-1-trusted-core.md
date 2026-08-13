# Simulation OS Phase 2.1 Trusted Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden Simulation OS so normal play receives only player-visible state, every consequential action is enforced by one server-side contract, existing campaigns remain valid, and further Phase 2 work can be added through focused services and registries.

**Architecture:** Keep the version-1 campaign snapshot as the authoritative D1 aggregate while introducing explicit player and developer read models, a single resolved action registry, deterministic domain handlers, and an application service between HTTP and the kernel. Preserve the existing adapter interfaces and idempotent optimistic-write behavior. Do not increment `engineSchemaVersion` unless implementation changes the persisted campaign shape.

**Tech Stack:** TypeScript 5.9, React 19, Next/Vinext, Cloudflare Workers, Cloudflare D1 and R2 adapters, Drizzle migrations, Node's built-in test runner, Sites deployment lifecycle.

## Global Constraints

- Scenario Packs remain data plus declared rules; no Navy JAG, congressional, diplomatic, or sandbox conditional may enter the kernel, services, rules, or application layer.
- Structured authoritative state outranks final records, the canonical event log, UI projections, and narrative prose.
- Maintain exactly one canonical event history.
- The consequential path remains Inspect → Prepare → Commit → Propagate; preparation stays reversible and client-owned.
- Exact idempotent replay is checked before stale-version rejection.
- AI output remains observation, draft, proposal, NPC/environment response, or structured signal until deterministic validation and an explicit commit.
- Hidden GM values never enter normal browser payloads, HTML, player logs, ordinary exports, or non-Director AI contexts.
- D1 remains authoritative structured storage, R2 remains the binary storage boundary, and browser storage is limited to display preferences and reversible unsent work.
- Existing schema-1 campaigns must continue to load and round-trip through export/import.
- All visible consequential controls must be enforced server-side, including explicit confirmation.
- Node version remains `>=22.13.0`; do not replace the package manager, Vinext structure, Sites bindings, or deployment manifest.

---

## Planned file structure

```text
app/
  api/simulation/route.ts              HTTP parsing and response mapping only
  components/simulation/               extracted product surfaces
    SimulationApp.tsx                  composition root
    SimulationShell.tsx                shell and responsive navigation
    developer/DeveloperMode.tsx        on-demand diagnostics UI
    preparation/PreparationPanel.tsx   reversible preparation and commit confirmation
    scenes/LiveScene.tsx                player-owned scene input
    start/                              start, library, settings, wizard
    shared/                             reusable display components

src/
  application/
    simulation-service.ts              use-case orchestration
    commands.ts                        typed application commands
    errors.ts                          application error taxonomy
    capabilities.ts                    truthful adapter report
  client/
    api.ts                              typed browser transport
    types.ts                            browser-safe response types
    useSimulationController.ts         screen and campaign controller
  domain/
    types.ts                            deterministic mutation result
    correspondence-service.ts          send and response-dependency behavior
    document-service.ts                submission and review behavior
    scene-service.ts                   start, turn, and close behavior
  projections/
    types.ts                            player and developer read models
    player.ts                           explicit player allowlist
    developer.ts                        owner diagnostics without GM values
  rules/
    types.ts                            rule result and action context
    authority.ts                        composable authority/access rules
    action-validation.ts               confirmation, fields, category, scene rules
  registries/
    actions.ts                          resolved action definitions and handlers
    modules.tsx                         renderer IDs to module components
  schemas/
    validation.ts                       path-aware validation results
    campaign.ts                         campaign runtime validator
    scenario-pack.ts                    pack runtime validator
    event.ts                            canonical event validator
  kernel/
    actions.ts                          commit pipeline only
    projection.ts                       compatibility exports only
  adapters/
    persistence.ts                      D1 queries without runtime DDL

tests/
  fixtures/campaign-schema-1.json       checked-in old campaign fixture
  projection.test.ts                    browser-state boundary
  validation.test.ts                    campaign and pack validation
  action-contract.test.ts               canonical action enforcement
  application-service.test.ts           use-case and optimistic-write behavior
  persistence-contract.test.ts          adapter contract and no-DDL guard
  api-contract.test.ts                  response/error shapes
  module-registry.test.ts               pack renderer compatibility
```

## Task 1: Lock the player-state and developer-state boundaries

**Files:**

- Create: `src/projections/types.ts`
- Create: `src/projections/player.ts`
- Create: `src/projections/developer.ts`
- Modify: `src/kernel/projection.ts`
- Modify: `src/kernel/index.ts`
- Test: `tests/projection.test.ts`

**Interfaces:**

- Consumes: `CampaignState`, `CanonicalEvent`, `DependencyRecord`, and `ScenarioPack`.
- Produces: `PlayerCampaignProjection`, `DeveloperSnapshot`, `projectForPlayer(campaign)`, and `projectForDeveloper(campaign, pack, capabilities, boundary)`.

- [ ] **Step 1: Write a failing projection boundary test**

```ts
test("player projection excludes operational and developer internals", () => {
  const campaign = createCampaignFixture();
  campaign.scheduledEvents.push(scheduledFixture());
  campaign.actionReceipts.push(receiptFixture());
  campaign.validationFailures.push("fixture failure");

  const projection = projectForPlayer(campaign) as Record<string, unknown>;

  assert.equal("scheduledEvents" in projection, false);
  assert.equal("actionReceipts" in projection, false);
  assert.equal("validationFailures" in projection, false);
  assert.equal("migrations" in projection, false);
  assert.deepEqual(
    projection.timeline,
    campaign.eventLog.filter((event) => event.visibility === "player").reverse(),
  );
});

test("developer snapshot exposes diagnostics but never hidden GM values", () => {
  const snapshot = projectForDeveloper(createCampaignFixture(), getScenarioPack("custom-sandbox"), {
    persistence: { status: "active" },
  }, {
    storage: "separate server table",
    includedInPlayerAPI: false,
  });

  assert.ok(Array.isArray(snapshot.actionReceipts));
  assert.ok(Array.isArray(snapshot.scheduledEvents));
  assert.equal(JSON.stringify(snapshot).includes("npcMotives"), false);
});
```

- [ ] **Step 2: Run the boundary test and verify failure**

Run: `node --test --experimental-strip-types tests/projection.test.ts`

Expected: FAIL because `PlayerCampaignProjection`, `projectForDeveloper`, and the allowlisted player projection do not exist.

- [ ] **Step 3: Define explicit read-model types**

```ts
export type PlayerCampaignProjection = Pick<
  CampaignState,
  | "engineSchemaVersion"
  | "campaignId"
  | "title"
  | "scenarioPackId"
  | "scenarioPackVersion"
  | "stateVersion"
  | "clock"
  | "player"
  | "navigation"
  | "records"
  | "knowledge"
  | "relationships"
  | "activeScene"
  | "settings"
> & {
  timeline: CanonicalEvent[];
  dependencySummaries: Array<Pick<DependencyRecord, "id" | "type" | "title" | "requestedFrom" | "createdAt" | "dueAt" | "status" | "resolvedAt">>;
};

export type DeveloperSnapshot = {
  engineSchemaVersion: number;
  scenarioPackId: string;
  scenarioPackVersion: string;
  stateVersion: number;
  eventLog: CanonicalEvent[];
  scheduledEvents: ScheduledEvent[];
  dependencies: DependencyRecord[];
  actionReceipts: ActionReceipt[];
  migrations: MigrationRecord[];
  validationFailures: string[];
  capabilities: CapabilityReport;
  hiddenStateBoundary: HiddenStateBoundaryReport;
};
```

- [ ] **Step 4: Implement field-by-field projection functions**

```ts
export function projectForPlayer(campaign: CampaignState): PlayerCampaignProjection {
  return {
    engineSchemaVersion: campaign.engineSchemaVersion,
    campaignId: campaign.campaignId,
    title: campaign.title,
    scenarioPackId: campaign.scenarioPackId,
    scenarioPackVersion: campaign.scenarioPackVersion,
    stateVersion: campaign.stateVersion,
    clock: structuredClone(campaign.clock),
    player: structuredClone(campaign.player),
    navigation: structuredClone(campaign.navigation),
    records: structuredClone(campaign.records),
    knowledge: campaign.knowledge
      .filter((item) => item.classification !== "RESTRICTED")
      .map((item) => structuredClone(item)),
    relationships: structuredClone(campaign.relationships),
    activeScene: structuredClone(campaign.activeScene),
    settings: structuredClone(campaign.settings),
    timeline: timelineProjection(campaign),
    dependencySummaries: campaign.dependencies.map(({ id, type, title, requestedFrom, createdAt, dueAt, status, resolvedAt }) => ({
      id, type, title, requestedFrom, createdAt, dueAt, status, resolvedAt,
    })),
  };
}
```

Implement `projectForDeveloper` with an equally explicit object literal; never spread `campaign` into either result.

- [ ] **Step 5: Run projection and existing tests**

Run: `node --test --experimental-strip-types tests/projection.test.ts tests/kernel.test.ts tests/ai-boundary.test.ts`

Expected: PASS with no change to persisted schema or kernel idempotency behavior.

- [ ] **Step 6: Commit the projection boundary**

```bash
git add src/projections src/kernel/projection.ts src/kernel/index.ts tests/projection.test.ts
git commit -m "refactor: separate player and developer projections"
```

## Task 2: Add path-aware runtime validation

**Files:**

- Create: `src/schemas/validation.ts`
- Create: `src/schemas/event.ts`
- Create: `src/schemas/campaign.ts`
- Create: `src/schemas/scenario-pack.ts`
- Modify: `src/scenario/registry.ts`
- Modify: `src/kernel/create.ts`
- Modify: `src/kernel/portability.ts`
- Test: `tests/validation.test.ts`
- Create: `tests/fixtures/campaign-schema-1.json`

**Interfaces:**

- Produces: `ValidationIssue`, `ValidationResult<T>`, `validateCanonicalEvent`, `validateCampaignState`, `assertValidCampaign`, `validateScenarioPackDeep`, and `assertValidScenarioPack`.
- Consumes: existing TypeScript types plus the attached `scenario-pack.schema.json`, `action.schema.json`, and `event.schema.json` field requirements.

- [ ] **Step 1: Add failing campaign, event, pack, and import tests**

```ts
test("campaign validator reports a nested path", () => {
  const invalid = createCampaignFixture() as unknown as Record<string, unknown>;
  (invalid.clock as Record<string, unknown>).ts = "not-a-date";
  const result = validateCampaignState(invalid);
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues[0], {
    path: "clock.ts",
    code: "invalid_datetime",
    message: "clock.ts must be an ISO-8601 timestamp",
  });
});

test("pack validator rejects an unknown handler and missing required field declaration", () => {
  const pack = structuredClone(getScenarioPack("custom-sandbox"));
  pack.actions[0] = { ...pack.actions[0], handler: "scenarioSpecificSecretHandler", requiredFields: [""] };
  const result = validateScenarioPackDeep(pack);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => issue.path === "actions.0.handler"));
  assert.ok(result.issues.some((issue) => issue.path === "actions.0.requiredFields.0"));
});

test("import rejects structurally corrupt schema-1 state before persistence", () => {
  const bundle = JSON.parse(readFileSync(fixturePath, "utf8"));
  bundle.campaign.records.messages[0].immutable = "yes";
  assert.throws(() => importCampaign(JSON.stringify(bundle), options), /records\.messages\.0\.immutable/);
});
```

- [ ] **Step 2: Run validation tests and verify failure**

Run: `node --test --experimental-strip-types tests/validation.test.ts`

Expected: FAIL because the path-aware validators do not exist and current import casts unvalidated JSON.

- [ ] **Step 3: Implement the validation result primitives**

```ts
export type ValidationIssue = {
  path: string;
  code: string;
  message: string;
};

export type ValidationResult<T> =
  | { ok: true; value: T; issues: [] }
  | { ok: false; issues: ValidationIssue[] };

export class StructuredValidationError extends Error {
  constructor(public readonly issues: ValidationIssue[]) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "));
  }
}
```

- [ ] **Step 4: Implement explicit nested validators**

Validate every required campaign root field; every clock field; player identity; each core record collection; knowledge classification; dependency type/status; scheduled-event status and fingerprint; canonical event visibility, causal IDs, and versions; receipt fields; settings enums; and migration record fields. Reject unknown future engine schemas before migration. Preserve additional pack-declared record payloads only when their declared schema accepts them.

```ts
export function assertValidCampaign(value: unknown): CampaignState {
  const result = validateCampaignState(value);
  if (!result.ok) throw new StructuredValidationError(result.issues);
  return result.value;
}
```

- [ ] **Step 5: Route pack registration, campaign creation, migration, and import through validation**

```ts
export const scenarioPacks = rawScenarioPacks.map((pack, index) =>
  assertValidScenarioPack(pack, `scenarioPacks.${index}`),
);

const migrated = migrateCampaign(raw, ENGINE_SCHEMA_VERSION);
const validated = assertValidCampaign(migrated);
```

- [ ] **Step 6: Check in a real schema-1 fixture**

Generate the fixture using the public `createCampaign()` contract and save the exported bundle in `tests/fixtures/campaign-schema-1.json`. The fixture must use stable IDs and timestamps so reviews show deterministic changes.

- [ ] **Step 7: Run validation, portability, and pack generality tests**

Run: `npm run test:unit`

Expected: PASS; all four installed packs validate and the checked-in schema-1 bundle imports successfully.

- [ ] **Step 8: Commit runtime validation**

```bash
git add src/schemas src/scenario/registry.ts src/kernel/create.ts src/kernel/portability.ts tests/validation.test.ts tests/fixtures/campaign-schema-1.json
git commit -m "feat: validate campaigns and scenario packs at runtime"
```

## Task 3: Create one resolved action registry

**Files:**

- Create: `src/registries/actions.ts`
- Create: `src/rules/types.ts`
- Create: `src/rules/action-validation.ts`
- Create: `src/rules/authority.ts`
- Modify: `src/scenario/types.ts`
- Modify: `src/kernel/types.ts`
- Modify: `scenarios/navy-jag-career.json`
- Modify: `scenarios/diplomatic-crisis.json`
- Modify: `scenarios/congressional-office.json`
- Modify: `scenarios/custom-sandbox.json`
- Test: `tests/action-contract.test.ts`

**Interfaces:**

- Produces: `ActionHandlerId`, `ResolvedActionDefinition`, `resolveActionDefinition(pack, actionId)`, `validateActionCommand(context)`, `AuthorityRuleRegistry`, and `CommitRequest.confirmed`.
- Consumes: pack action declarations and generic core action declarations.

- [ ] **Step 1: Write failing registry and enforcement tests**

```ts
test("one action definition supplies client preparation and server enforcement metadata", () => {
  const definition = resolveActionDefinition(getScenarioPack("congressional-office"), "send_outreach");
  assert.equal(definition.handlerId, "sendMessage");
  assert.deepEqual(definition.requiredFields, ["subject", "body"]);
  assert.equal(definition.explicitConfirmation, true);
  assert.equal(definition.preparation.commitActionId, "send_outreach");
});

test("a direct API-style commit cannot bypass explicit confirmation", () => {
  const campaign = createCampaignFixture("congressional-office");
  assert.throws(() => commitAction(campaign, pack, {
    actionId: "send_outreach",
    expectedVersion: 0,
    idempotencyKey: "unconfirmed-1",
    confirmed: false,
    payload: { subject: "Briefing", body: "Please advise." },
  }), (error: unknown) => error instanceof ActionValidationError && error.code === "CONFIRMATION_REQUIRED");
});

test("required fields and authority rules are enforced after replay and version checks", () => {
  const campaign = createCampaignFixture("congressional-office");
  assert.throws(() => commitAction(campaign, pack, {
    actionId: "send_outreach",
    expectedVersion: 0,
    idempotencyKey: "invalid-fields-1",
    confirmed: true,
    payload: { subject: "Briefing" },
  }), /body is required/);
});
```

- [ ] **Step 2: Run the contract tests and verify failure**

Run: `node --test --experimental-strip-types tests/action-contract.test.ts`

Expected: FAIL because `confirmed`, the resolved registry, and server validation errors do not exist.

- [ ] **Step 3: Define the resolved action contract**

```ts
export type PreparationHandlerId = "prepareReply" | "draftDocument" | "routeOpenAction";
export type ConsequentialHandlerId = "sendMessage" | "submitDocument" | "startScene" | "sceneTurn" | "closeScene";
export type ActionHandlerId = PreparationHandlerId | ConsequentialHandlerId;

export type ResolvedActionDefinition = {
  id: string;
  label: string;
  category: ActionCategory;
  handlerId: ActionHandlerId;
  recordTypes: string[];
  requiredFields: string[];
  authorityRuleId: string | null;
  timeCostMinutes: number;
  explicitConfirmation: boolean;
  aiAssistAllowed: boolean;
  liveSceneRequirement: "required" | "forbidden" | "either";
  clientWritableFields: string[];
  serverGeneratedFields: string[];
  preparation: {
    kind: "message" | "document" | "scene" | "scene_close" | "open_action";
    commitActionId: string | null;
  };
};
```

- [ ] **Step 4: Build whitelisted generic handler metadata**

Create a registry keyed by every declared generic handler ID. Each entry declares its default required fields, time cost, confirmation rule, scene requirement, and preparation kind. `resolveActionDefinition` merges a pack action with these defaults and rejects undeclared handlers. Preparation actions may declare a pack-level `commitActionId`; when it is null, the work remains a reversible browser draft with no Commit button. Do not guess a commit action by searching for the first action in a category.

```ts
const ACTION_HANDLERS: Record<ActionHandlerId, GenericActionMetadata> = {
  prepareReply: { requiredFields: [], timeCostMinutes: 0, explicitConfirmation: false, liveSceneRequirement: "either", preparationKind: "message", consequential: false },
  draftDocument: { requiredFields: [], timeCostMinutes: 0, explicitConfirmation: false, liveSceneRequirement: "either", preparationKind: "document", consequential: false },
  routeOpenAction: { requiredFields: [], timeCostMinutes: 0, explicitConfirmation: false, liveSceneRequirement: "either", preparationKind: "open_action", consequential: false },
  sendMessage: { requiredFields: ["subject", "body"], timeCostMinutes: 10, explicitConfirmation: true, liveSceneRequirement: "forbidden", preparationKind: "message" },
  submitDocument: { requiredFields: ["title", "body"], timeCostMinutes: 30, explicitConfirmation: true, liveSceneRequirement: "forbidden", preparationKind: "document" },
  startScene: { requiredFields: ["participant", "purpose"], timeCostMinutes: 0, explicitConfirmation: true, liveSceneRequirement: "forbidden", preparationKind: "scene" },
  sceneTurn: { requiredFields: ["playerText", "npcText"], timeCostMinutes: 5, explicitConfirmation: false, liveSceneRequirement: "required", preparationKind: "open_action", clientWritableFields: ["playerText"], serverGeneratedFields: ["npcText"] },
  closeScene: { requiredFields: [], timeCostMinutes: 10, explicitConfirmation: true, liveSceneRequirement: "required", preparationKind: "scene_close" },
};
```

- [ ] **Step 5: Declare preparation-to-commit links in pack data**

Add `commitActionId?: string | null` to `ScenarioAction`. Set Navy JAG `reply_message.commitActionId` to `send_message` and Diplomatic Crisis `draft_cable.commitActionId` to `send_cable`. Set Congressional Office `draft_memo.commitActionId` and Custom Sandbox `open_action.commitActionId` to null because neither pack currently declares a compatible consequential record action. Pack validation must reject a non-null link when the target is absent, targets an inspect/prepare action, or points back to itself.

- [ ] **Step 6: Implement generic validation and authority rule composition**

```ts
export function validateActionCommand(context: ActionValidationContext): void {
  const { definition, request, campaign, role } = context;
  if (definition.explicitConfirmation && request.confirmed !== true) {
    throw new ActionValidationError("CONFIRMATION_REQUIRED", `${definition.label} requires explicit confirmation`);
  }
  for (const field of definition.requiredFields) requirePayloadField(request.payload, field);
  enforceSceneRequirement(definition.liveSceneRequirement, campaign.activeScene);
  authorityRules.evaluate(definition.authorityRuleId, { campaign, role, payload: request.payload });
}
```

Reject a client payload containing any field listed in `serverGeneratedFields`. For `sceneTurn`, the application service validates `playerText`, requests one Scene Actor proposal, validates `npcText`, and supplies it through an internal trusted payload before kernel dispatch. A browser caller cannot provide or overwrite NPC dialogue.

Start with composable generic rules for `hasAuthorityTag`, `hasAccessTag`, `recordVisible`, and `selfOrDelegableOwner`. A null rule allows the action. Unknown rule IDs fail closed.

- [ ] **Step 7: Run contract and Scenario Pack tests**

Run: `node --test --experimental-strip-types tests/action-contract.test.ts tests/kernel.test.ts tests/validation.test.ts`

Expected: PASS; all four packs resolve actions without scenario-specific branches.

- [ ] **Step 8: Commit the registry contract**

```bash
git add src/registries/actions.ts src/rules src/scenario/types.ts src/kernel/types.ts scenarios tests/action-contract.test.ts
git commit -m "feat: centralize action contracts and authority rules"
```

## Task 4: Extract deterministic domain handlers from the kernel

**Files:**

- Create: `src/domain/types.ts`
- Create: `src/domain/correspondence-service.ts`
- Create: `src/domain/document-service.ts`
- Create: `src/domain/scene-service.ts`
- Modify: `src/kernel/actions.ts`
- Test: `tests/domain-services.test.ts`
- Modify: `tests/kernel.test.ts`

**Interfaces:**

- Produces: `DomainMutationResult`, `CorrespondenceService.send`, `DocumentService.submit`, `SceneService.start`, `SceneService.turn`, and `SceneService.close`.
- Consumes: validated `CampaignState`, `ResolvedActionDefinition`, `CommitRequest`, deterministic IDs, and source event ID.

- [ ] **Step 1: Write failing domain-service contract tests**

```ts
test("correspondence service deterministically creates a sent record and pending response", () => {
  const campaign = createCampaignFixture();
  const messageId = makeId("message", campaign.campaignId, "send-domain-1");
  const dependencyId = makeId("dependency", messageId, "response");
  const scheduledId = makeId("scheduled", messageId, "callback");
  const result = correspondenceService.send(campaign, commandFixture({
    idempotencyKey: "send-domain-1",
    payload: { to: "Supervisor", subject: "Review", body: "Please review." },
  }), "evt-send-domain-1");
  assert.deepEqual(result.createdIds, [messageId, dependencyId, scheduledId]);
  assert.equal(campaign.records.messages.at(-1)?.immutable, true);
  assert.equal(campaign.dependencies.at(-1)?.status, "pending");
  assert.equal(result.scheduledConsequences[0]?.causeEventId, "evt-send-domain-1");
});

test("scene closure records NPC statements as reported rather than fact", () => {
  const campaign = campaignWithActiveScene();
  const result = sceneService.close(campaign, closeCommandFixture(), "evt-close-1");
  const interaction = campaign.records.interactions.at(-1)!;
  assert.ok(interaction.factsLearned.every((statement) => statement.startsWith("Counterpart stated:")));
  assert.equal(campaign.activeScene, null);
  assert.ok(result.affectedIds.includes(interaction.id));
});
```

- [ ] **Step 2: Run the domain tests and verify failure**

Run: `node --test --experimental-strip-types tests/domain-services.test.ts`

Expected: FAIL because domain service modules do not exist.

- [ ] **Step 3: Define the mutation result**

```ts
export type DomainMutationResult = {
  affectedIds: string[];
  createdIds: string[];
  publicEventPayload: Record<string, unknown>;
  scheduledConsequences: ScheduledEvent[];
};
```

- [ ] **Step 4: Move existing generic mutations without changing behavior**

Move `sendMessage` to `CorrespondenceService`, `submitDocument` to `DocumentService`, and scene start/turn/close to `SceneService`. Keep deterministic IDs, immutable sent records, pending dependency creation, time-independent mutation behavior, relationship evidence, and follow-up creation intact. Services mutate the cloned aggregate passed by the kernel but do not advance the clock, append the action event, store a receipt, or call persistence.

- [ ] **Step 5: Replace the kernel handler switch with registry dispatch**

```ts
const mutation = actionHandlers.execute(definition.handlerId, {
  campaign,
  request,
  sourceEventId: eventId,
});
for (const scheduled of mutation.scheduledConsequences) enqueueScheduled(campaign, scheduled);
```

The kernel remains responsible for idempotency, state version, validation ordering, the one canonical action event, clock advancement, receipt storage, and the returned aggregate.

- [ ] **Step 6: Run domain, kernel, and projection tests**

Run: `node --test --experimental-strip-types tests/domain-services.test.ts tests/kernel.test.ts tests/action-contract.test.ts tests/projection.test.ts`

Expected: PASS with the same Phase 1 records, events, dependency queue, and idempotency behavior.

- [ ] **Step 7: Commit the service extraction**

```bash
git add src/domain src/kernel/actions.ts tests/domain-services.test.ts tests/kernel.test.ts
git commit -m "refactor: extract generic domain action services"
```

## Task 5: Introduce the simulation application service

**Files:**

- Create: `src/application/commands.ts`
- Create: `src/application/errors.ts`
- Create: `src/application/capabilities.ts`
- Create: `src/application/simulation-service.ts`
- Test: `tests/application-service.test.ts`
- Modify: `src/adapters/persistence.ts`

**Interfaces:**

- Produces: `DefaultSimulationApplicationService` implementing `listCampaigns`, `createCampaign`, `openCampaign`, `commit`, `advanceTime`, `requestAI`, `getDeveloperSnapshot`, `exportCampaign`, and `importCampaign`.
- Consumes: `PersistenceAdapter`, `ClockSchedulerAdapter`, AI orchestrator, pack registry, validators, projections, and authentication actor.

- [ ] **Step 1: Write an in-memory adapter and failing service tests**

```ts
test("opening a campaign performs due catch-up then returns only a player projection", async () => {
  const store = new MemoryPersistenceAdapter(campaignWithDueEvent());
  const service = createService({ persistence: store, scheduler: new CatchUpClockSchedulerAdapter() });
  const result = await service.openCampaign(actorFixture(), "cmp-due");
  assert.equal(result.stateVersion, 1);
  assert.equal("scheduledEvents" in result, false);
  assert.equal(store.saveAttempts, 1);
});

test("optimistic save conflict reloads and returns an exact replay receipt", async () => {
  const store = new ConflictThenReplayPersistenceAdapter();
  const service = createService({ persistence: store });
  const result = await service.commit(actorFixture(), commitCommandFixture());
  assert.equal(result.replayed, true);
  assert.equal(result.receipt.idempotencyKey, commitCommandFixture().idempotencyKey);
});
```

- [ ] **Step 2: Run the application tests and verify failure**

Run: `node --test --experimental-strip-types tests/application-service.test.ts`

Expected: FAIL because the application service and typed commands do not exist.

- [ ] **Step 3: Define typed commands and application errors**

```ts
export type CommitCommand = CommitRequest & { campaignId: string };
export type AdvanceTimeCommand = { campaignId: string; minutes: number; idempotencyKey: string };
export type AICommand = { campaignId: string; role: AIRole; task: string; context: Record<string, unknown> };

export class CampaignNotFoundError extends Error { readonly code = "CAMPAIGN_NOT_FOUND"; }
export class StorageUnavailableError extends Error { readonly code = "STORAGE_UNAVAILABLE"; }
export class FutureSchemaError extends Error { readonly code = "FUTURE_SCHEMA"; }
```

- [ ] **Step 4: Implement use-case orchestration**

```ts
async commit(actor: AuthenticatedActor, command: CommitCommand): Promise<CommitResponse> {
  const current = await this.requireCampaign(actor, command.campaignId);
  const result = commitAction(current, this.packs.get(current.scenarioPackId), command);
  if (!result.replayed) {
    const saved = await this.persistence.saveCampaign(actor.id, result.campaign, current.stateVersion);
    if (!saved) return this.recoverConcurrentCommit(actor, command);
  }
  return {
    campaign: projectForPlayer(result.campaign),
    receipt: publicReceipt(result.receipt),
    replayed: result.replayed,
  };
}
```

Implement each remaining method so the route never performs persistence sequencing directly. `openCampaign` owns catch-up-on-open. `getDeveloperSnapshot` loads only the authoritative campaign, not hidden GM values. `requestAI` loads hidden state only for the Director role and passes it only to the Director context builder.

For `core.scene_turn`, `commit()` must remove any client-supplied `npcText`, validate the player's `playerText`, request a Scene Actor proposal, validate the returned NPC/environment structure, and only then call the internal kernel commit with the trusted `npcText`. If the AI step fails, return an AI-only recoverable error before changing campaign state; retrying it uses the same player text and does not duplicate a committed turn.

- [ ] **Step 5: Run the application and adapter contract tests**

Run: `node --test --experimental-strip-types tests/application-service.test.ts tests/kernel.test.ts tests/ai-boundary.test.ts`

Expected: PASS, including exact retry recovery after a simulated lost response.

- [ ] **Step 6: Commit the application boundary**

```bash
git add src/application src/adapters/persistence.ts tests/application-service.test.ts
git commit -m "feat: add simulation application service"
```

## Task 6: Make migrations the sole D1 schema authority

**Files:**

- Modify: `src/adapters/persistence.ts`
- Modify: `db/schema.ts`
- Create: `drizzle/0001_phase_2_schema_authority.sql`
- Create: `drizzle/meta/0001_snapshot.json`
- Modify: `drizzle/meta/_journal.json`
- Test: `tests/persistence-contract.test.ts`
- Modify: `docs/architecture-decisions.md`

**Interfaces:**

- Produces: `PersistenceAdapter.checkHealth()` and D1 queries that issue no `CREATE`, `ALTER`, `DROP`, or `PRAGMA` statement during an application request.
- Consumes: Sites-managed Drizzle migrations and the existing `DB` binding.

- [ ] **Step 1: Write a failing no-DDL adapter test**

```ts
test("normal persistence calls never execute schema DDL", async () => {
  const db = new RecordingD1Database();
  const adapter = new D1PersistenceAdapter(db);
  await adapter.listCampaigns("owner-1");
  assert.equal(db.sql.some((statement) => /\b(CREATE|ALTER|DROP|PRAGMA)\b/i.test(statement)), false);
});

test("health check reports a missing migration without attempting repair", async () => {
  const db = new MissingCampaignTableDatabase();
  const adapter = new D1PersistenceAdapter(db);
  const health = await adapter.checkHealth();
  assert.deepEqual(health, { ok: false, code: "D1_SCHEMA_UNAVAILABLE" });
  assert.equal(db.sql.some((statement) => /\bCREATE\b/i.test(statement)), false);
});
```

- [ ] **Step 2: Run persistence tests and verify failure**

Run: `node --test --experimental-strip-types tests/persistence-contract.test.ts`

Expected: FAIL because `ready()` executes three table-creation statements and an index statement.

- [ ] **Step 3: Remove `ready()` and add a read-only health check**

```ts
async checkHealth(): Promise<PersistenceHealth> {
  try {
    await (await this.database()).prepare("SELECT state_version FROM campaigns LIMIT 1").first();
    return { ok: true };
  } catch {
    return { ok: false, code: "D1_SCHEMA_UNAVAILABLE" };
  }
}
```

Remove every `await this.ready()` call. Do not replace it with another initializer.

- [ ] **Step 4: Reconcile Drizzle schema and initial migration**

Add the existing production index to `db/schema.ts` with Drizzle's `index()` declaration and generate the named forward migration. Do not edit the applied `0000` migration to change production history. Because Phase 1 may already have created this index at request time, the generated statement must be made idempotent with `IF NOT EXISTS` before deployment.

Run: `npm run db:generate -- --name phase_2_schema_authority`

Expected: `drizzle/0001_phase_2_schema_authority.sql` contains only `CREATE INDEX IF NOT EXISTS campaigns_owner_updated_idx ON campaigns (owner_id, updated_at)` and no destructive statement.

- [ ] **Step 5: Record the decision**

Add ADR-008 stating that Drizzle migration files are the sole D1 schema authority and normal requests fail clearly rather than self-modifying the schema.

- [ ] **Step 6: Run persistence tests and the production build**

Run: `node --test --experimental-strip-types tests/persistence-contract.test.ts && npm run build`

Expected: PASS and a valid worker artifact with Drizzle files present.

- [ ] **Step 7: Commit migration discipline**

```bash
git add src/adapters/persistence.ts db/schema.ts drizzle docs/architecture-decisions.md tests/persistence-contract.test.ts
git commit -m "refactor: make migrations the sole D1 schema authority"
```

## Task 7: Reduce the API route to a transport adapter

**Files:**

- Modify: `app/api/simulation/route.ts`
- Create: `src/application/http.ts`
- Test: `tests/api-contract.test.ts`

**Interfaces:**

- Produces: `parseSimulationCommand`, `applicationErrorResponse`, and the stable response shapes `SimulationBootstrap`, `CampaignResponse`, `CommitResponse`, `DeveloperSnapshotResponse`, and `ErrorResponse`.
- Consumes: `DefaultSimulationApplicationService` and `requireActor()`.

- [ ] **Step 1: Write failing API contract tests**

```ts
test("campaign GET returns a player projection without diagnostics", async () => {
  const response = await GET(requestFor("/api/simulation?campaignId=cmp-1", actorHeaders));
  const body = await response.json() as Record<string, unknown>;
  const campaign = body.campaign as Record<string, unknown>;
  assert.equal(response.status, 200);
  assert.equal("scheduledEvents" in campaign, false);
  assert.equal("hiddenGMStateBoundary" in body, false);
});

test("developer snapshot is a separate explicit operation", async () => {
  const response = await POST(jsonRequest({ operation: "developerSnapshot", campaignId: "cmp-1" }));
  const body = await response.json() as Record<string, unknown>;
  assert.ok(body.developerSnapshot);
  assert.equal(JSON.stringify(body).includes("npcMotives"), false);
});

test("structured validation errors use a stable 422 contract", async () => {
  const response = await POST(jsonRequest({ operation: "commit", campaignId: "cmp-1", request: {} }));
  const body = await response.json() as ErrorResponse;
  assert.equal(response.status, 422);
  assert.equal(body.code, "VALIDATION_FAILED");
  assert.ok(body.issues.some((issue) => issue.path === "request.actionId"));
});
```

Inject the application service through an exported `createRouteHandlers(service)` factory so route tests do not require D1.

- [ ] **Step 2: Run API tests and verify failure**

Run: `node --test --experimental-strip-types tests/api-contract.test.ts`

Expected: FAIL because the current route performs use cases directly and returns diagnostics with normal campaign loads.

- [ ] **Step 3: Implement HTTP parsing and error mapping**

```ts
export type ErrorResponse = {
  error: string;
  code: string;
  issues?: ValidationIssue[];
  latestVersion?: number;
};

export function applicationErrorResponse(error: unknown): Response {
  if (error instanceof AuthenticationRequiredError) {
    return Response.json({ error: "Sign in with ChatGPT to continue", code: "AUTHENTICATION_REQUIRED" }, { status: 401 });
  }
  if (error instanceof CampaignNotFoundError) {
    return Response.json({ error: error.message, code: error.code }, { status: 404 });
  }
  if (error instanceof StructuredValidationError) {
    return Response.json({ error: "Request validation failed", code: "VALIDATION_FAILED", issues: error.issues }, { status: 422 });
  }
  if (error instanceof StateConflictError) {
    return Response.json({ error: error.message, code: error.code, latestVersion: error.latestVersion }, { status: 409 });
  }
  if (error instanceof IdempotencyConflictError) {
    return Response.json({ error: error.message, code: error.code }, { status: 409 });
  }
  if (error instanceof StorageUnavailableError) {
    return Response.json({ error: "Simulation storage is temporarily unavailable", code: error.code }, { status: 503 });
  }
  return Response.json({ error: "Simulation OS encountered an unexpected error", code: "UNEXPECTED_ERROR" }, { status: 500 });
}
```

The implemented mapper must explicitly handle authentication (401), missing campaign (404), validation (422), state/idempotency conflict (409), unavailable capability (503), and unexpected failure (500). Log no campaign content or hidden state.

- [ ] **Step 4: Replace route business logic with application-service calls**

```ts
export function createRouteHandlers(service: SimulationApplicationService) {
  return {
    async GET(request: Request) {
      try {
        const actor = requireActor(request);
        const campaignId = new URL(request.url).searchParams.get("campaignId");
        return Response.json(campaignId
          ? { campaign: await service.openCampaign(actor, campaignId) }
          : await service.listCampaigns(actor));
      } catch (error) {
        return applicationErrorResponse(error);
      }
    },
    async POST(request: Request) {
      try {
        const actor = requireActor(request);
        const command = parseSimulationCommand(await request.json());
        switch (command.operation) {
          case "create": return Response.json({ campaign: await service.createCampaign(actor, command.input) }, { status: 201 });
          case "import": return Response.json({ campaign: await service.importCampaign(actor, command.serialized) }, { status: 201 });
          case "export": return Response.json({ serialized: await service.exportCampaign(actor, command.campaignId) });
          case "commit": return Response.json(await service.commit(actor, command));
          case "advance": return Response.json(await service.advanceTime(actor, command));
          case "ai": return Response.json({ proposal: await service.requestAI(actor, command) });
          case "developerSnapshot": return Response.json({ developerSnapshot: await service.getDeveloperSnapshot(actor, command.campaignId) });
        }
      } catch (error) {
        return applicationErrorResponse(error);
      }
    },
  };
}
```

- [ ] **Step 5: Run API, application, and AI boundary tests**

Run: `node --test --experimental-strip-types tests/api-contract.test.ts tests/application-service.test.ts tests/ai-boundary.test.ts`

Expected: PASS; only the Director path can request hidden state, and normal GET responses contain no diagnostics.

- [ ] **Step 6: Commit the transport boundary**

```bash
git add app/api/simulation/route.ts src/application/http.ts tests/api-contract.test.ts
git commit -m "refactor: reduce simulation route to transport logic"
```

## Task 8: Split the client and use browser-safe response types

**Files:**

- Create: `src/client/types.ts`
- Create: `src/client/api.ts`
- Create: `src/client/useSimulationController.ts`
- Create: `app/components/simulation/SimulationApp.tsx`
- Create: `app/components/simulation/SimulationShell.tsx`
- Create: `app/components/simulation/start/StartScreen.tsx`
- Create: `app/components/simulation/start/NewSimulationWizard.tsx`
- Create: `app/components/simulation/start/ScenarioLibrary.tsx`
- Create: `app/components/simulation/start/SettingsScreen.tsx`
- Create: `app/components/simulation/preparation/PreparationPanel.tsx`
- Create: `app/components/simulation/scenes/LiveScene.tsx`
- Create: `app/components/simulation/developer/DeveloperMode.tsx`
- Create: `app/components/simulation/shared/components.tsx`
- Modify: `app/components/SimulationApp.tsx`
- Test: `tests/client-boundary.test.mjs`

**Interfaces:**

- Produces: browser transport functions typed only with projections, `useSimulationController`, and focused screen components.
- Consumes: `PlayerCampaignProjection`, `DeveloperSnapshot`, Scenario Pack declarations, and stable API responses.

- [ ] **Step 1: Write a failing client-source boundary test**

```js
test("client simulation sources never import authoritative CampaignState", async () => {
  const files = await clientSimulationFiles();
  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.equal(/\bCampaignState\b/.test(source), false, `${file} imports authoritative state`);
  }
});

test("Developer Mode requests diagnostics only when opened", async () => {
  const controllerSource = await readFile("src/client/useSimulationController.ts", "utf8");
  assert.match(controllerSource, /openDeveloperMode[\s\S]*developerSnapshot/);
  assert.doesNotMatch(controllerSource, /openCampaign[\s\S]{0,400}developerSnapshot/);
});
```

- [ ] **Step 2: Run the client boundary test and verify failure**

Run: `node --test tests/client-boundary.test.mjs`

Expected: FAIL because the monolithic component imports `CampaignState` and receives normal-load diagnostics.

- [ ] **Step 3: Define the browser API around safe response types**

```ts
export async function openCampaign(campaignId: string): Promise<PlayerCampaignProjection> {
  return apiGet<{ campaign: PlayerCampaignProjection }>(`/api/simulation?campaignId=${encodeURIComponent(campaignId)}`)
    .then((response) => response.campaign);
}

export async function loadDeveloperSnapshot(campaignId: string): Promise<DeveloperSnapshot> {
  return apiPost<{ developerSnapshot: DeveloperSnapshot }>({ operation: "developerSnapshot", campaignId })
    .then((response) => response.developerSnapshot);
}
```

- [ ] **Step 4: Extract the controller without changing visible behavior**

Move screen selection, campaign loading, preparation draft, conflict recovery, AI requests, time advancement, import/export, and error status into `useSimulationController`. Keep unsent preparation state in the hook and preserve it when a commit returns `STATE_CONFLICT`.

```ts
if (error instanceof ApiError && error.code === "STATE_CONFLICT") {
  const latest = await openCampaign(activeCampaignId);
  setCampaign(latest);
  setPrepared((current) => current && { ...current, basedOnVersion: latest.stateVersion, needsReview: true });
  return;
}
```

- [ ] **Step 5: Extract focused screens and panels**

Move existing markup without redesigning it. `app/components/SimulationApp.tsx` becomes a compatibility export:

```ts
export { SimulationApp } from "./simulation/SimulationApp";
```

Developer Mode receives `DeveloperSnapshot | null`, displays a loading/error state, and triggers `openDeveloperMode()` only from its separate start-screen or in-campaign developer entry.

- [ ] **Step 6: Run client boundary, render, unit, and lint tests**

Run: `node --test tests/client-boundary.test.mjs && npm run test:unit && npm run lint`

Expected: PASS; no client simulation source imports `CampaignState`.

- [ ] **Step 7: Commit the client separation**

```bash
git add app/components src/client tests/client-boundary.test.mjs
git commit -m "refactor: split the simulation client around safe projections"
```

## Task 9: Replace client action remapping with registry descriptors

**Files:**

- Create: `src/registries/preparation.ts`
- Create: `src/modules/registry.tsx`
- Create: `src/modules/types.ts`
- Move: module components from `app/components/simulation/SimulationApp.tsx` into `src/modules/*`
- Modify: `src/client/useSimulationController.ts`
- Modify: `app/components/simulation/preparation/PreparationPanel.tsx`
- Test: `tests/module-registry.test.ts`

**Interfaces:**

- Produces: `getPreparationDescriptor(pack, actionId)`, `MODULE_RENDERERS`, and `renderScenarioModule(rendererId, props)`.
- Consumes: the resolved action registry and Scenario Pack renderer IDs.

- [ ] **Step 1: Write failing preparation and module-registry tests**

```ts
test("every installed module renderer resolves without a scenario conditional", () => {
  for (const pack of scenarioPacks) {
    for (const module of pack.modules) {
      assert.ok(resolveModuleRenderer(module.renderer), `${pack.id}:${module.renderer}`);
    }
  }
});

test("preparation descriptor and commit definition resolve to the same action", () => {
  for (const pack of scenarioPacks) {
    for (const action of pack.actions.filter((candidate) => candidate.category !== "inspect")) {
      const preparation = getPreparationDescriptor(pack, action.id);
      if (preparation.commitActionId) {
        const resolved = resolveActionDefinition(pack, preparation.commitActionId);
        assert.equal(preparation.commitActionId, resolved.id);
        assert.equal(preparation.explicitConfirmation, resolved.explicitConfirmation);
      } else {
        assert.ok(["prepare", "external_prepare"].includes(action.category));
      }
    }
  }
});
```

- [ ] **Step 2: Run registry tests and verify failure**

Run: `node --test --experimental-strip-types tests/module-registry.test.ts`

Expected: FAIL because UI preparation metadata remains in `preparationForAction()` and module rendering remains a switch.

- [ ] **Step 3: Derive preparation descriptors from resolved actions**

```ts
export function getPreparationDescriptor(pack: ScenarioPack, actionId: string): PreparationDescriptor {
  const action = resolveActionDefinition(pack, actionId);
  const commit = action.preparation.commitActionId
    ? resolveActionDefinition(pack, action.preparation.commitActionId)
    : null;
  return {
    actionId: action.id,
    commitActionId: action.preparation.commitActionId,
    label: action.label,
    kind: action.preparation.kind,
    requiredFields: commit?.requiredFields ?? action.requiredFields,
    explicitConfirmation: commit?.explicitConfirmation ?? false,
    aiAssistAllowed: action.aiAssistAllowed,
  };
}
```

- [ ] **Step 4: Implement the module renderer registry**

```tsx
export const MODULE_RENDERERS: Record<string, ModuleRenderer> = {
  home: HomeModule,
  inbox: InboxModule,
  task_queue: WorkModule,
  matter_workspace: MattersModule,
  people: PeopleModule,
  calendar: CalendarModule,
  files: FilesModule,
  timeline: TimelineModule,
  director: DirectorModule,
  knowledge: KnowledgeModule,
  world: WorldModule,
  generic: GenericModule,
};
```

Unknown renderer IDs fail pack validation before a campaign can be created.

- [ ] **Step 5: Remove `preparationForAction` and the module renderer switch**

Search: `rg -n "preparationForAction|switch \(module|case \"home\"|case \"inbox\"" app src`

Expected after edit: no client action remapping function and no scenario module switch outside the renderer registry.

- [ ] **Step 6: Run registry, client, and scenario tests**

Run: `node --test --experimental-strip-types tests/module-registry.test.ts tests/kernel.test.ts tests/validation.test.ts && node --test tests/client-boundary.test.mjs`

Expected: PASS for all four installed Scenario Packs.

- [ ] **Step 7: Commit registry-driven rendering and preparation**

```bash
git add src/registries/preparation.ts src/modules src/client/useSimulationController.ts app/components/simulation/preparation/PreparationPanel.tsx tests/module-registry.test.ts
git commit -m "refactor: drive modules and preparation from registries"
```

## Task 10: Add clear recovery states and complete visible Phase 1 controls

**Files:**

- Modify: `src/client/useSimulationController.ts`
- Modify: `app/components/simulation/SimulationApp.tsx`
- Modify: `src/modules/inbox/InboxModule.tsx`
- Modify: `src/modules/matters/MattersModule.tsx`
- Modify: `src/modules/work/WorkModule.tsx`
- Modify: `app/globals.css`
- Test: `tests/rendered-html.test.mjs`
- Test: `tests/product-controls.test.mjs`

**Interfaces:**

- Produces: typed `AppStatus`, retryable load state, functional Inbox record linkage preparation, selectable Matter tabs, and honest disabled states for deferred actions.
- Consumes: player projection, application error codes, and module registry.

- [ ] **Step 1: Write failing product-control tests**

```js
test("every rendered button has an action, form behavior, or disabled explanation", async () => {
  const sources = await moduleAndScreenSources();
  const violations = findBareButtons(sources);
  assert.deepEqual(violations, []);
});

test("the app distinguishes unavailable storage from ordinary loading", async () => {
  const source = await readFile("app/components/simulation/SimulationApp.tsx", "utf8");
  assert.match(source, /STORAGE_UNAVAILABLE/);
  assert.match(source, /Retry opening Simulation OS/);
});
```

- [ ] **Step 2: Run product-control tests and verify failure**

Run: `node --test tests/product-controls.test.mjs tests/rendered-html.test.mjs`

Expected: FAIL on the Inbox `Link to work` control, static Matter tab buttons, and the single undifferentiated loading/error experience.

- [ ] **Step 3: Implement typed application status and recovery**

```ts
export type AppStatus =
  | { kind: "loading"; message: string }
  | { kind: "ready" }
  | { kind: "recoverable_error"; code: string; message: string; retry: "bootstrap" | "campaign" | "ai" }
  | { kind: "conflict"; message: string; draftPreserved: true };
```

Authentication, storage, validation, state conflict, and AI-only failures must display different messages and actions. A failed bootstrap never remains indefinitely on “Opening the operating environment.”

- [ ] **Step 4: Make existing placeholder controls honest and functional**

Connect Inbox `Link to work` to a reversible task/link preparation using the existing selected message. Give Matters tabs real client selection and render linked tasks, communications, documents, people, and canonical-event activity from the player projection. Where a Phase 2.5 workflow does not exist yet, render the control disabled with a concise explanation such as “File upload becomes available after the record-storage release,” rather than showing an inert button.

- [ ] **Step 5: Verify responsive recovery and record layouts**

Add CSS at the existing phone breakpoint so retry panels, Matter tabs, and preparation actions use full-width controls, horizontal tab scrolling, visible focus states, and minimum 44px touch targets.

- [ ] **Step 6: Run product, render, unit, and lint tests**

Run: `node --test tests/product-controls.test.mjs && npm run test:unit && npm run lint && npm run build`

Expected: PASS; no bare Phase 1 control remains and production build succeeds.

- [ ] **Step 7: Commit recovery and control completion**

```bash
git add src/client app/components/simulation src/modules app/globals.css tests/product-controls.test.mjs tests/rendered-html.test.mjs
git commit -m "fix: complete Phase 1 controls and recovery states"
```

## Task 11: Record migration policy and Phase 2 architecture decisions

**Files:**

- Modify: `docs/architecture-decisions.md`
- Create: `docs/campaign-schema-policy.md`
- Create: `docs/action-extension-guide.md`
- Modify: `CHANGELOG.md`
- Test: `tests/documentation-contract.test.mjs`

**Interfaces:**

- Produces: documented rules for projections, registries, D1 migrations, campaign migrations, pack migrations, and safe action extension.
- Consumes: the implemented public types and registry function names.

- [ ] **Step 1: Write a failing documentation contract test**

```js
test("architecture documentation names every extension boundary", async () => {
  const docs = await readDocs([
    "docs/architecture-decisions.md",
    "docs/campaign-schema-policy.md",
    "docs/action-extension-guide.md",
  ]);
  for (const required of [
    "PlayerCampaignProjection",
    "DeveloperSnapshot",
    "resolveActionDefinition",
    "validateActionCommand",
    "campaign migration",
    "Scenario Pack migration",
    "D1 migration",
  ]) assert.match(docs, new RegExp(required));
});
```

- [ ] **Step 2: Run the documentation test and verify failure**

Run: `node --test tests/documentation-contract.test.mjs`

Expected: FAIL because the new policy and extension documents do not exist.

- [ ] **Step 3: Add architecture decisions**

Record:

- ADR-008: player and developer projections are explicit read models;
- ADR-009: one resolved action definition drives preparation and commit enforcement;
- ADR-010: HTTP routes delegate use cases to the application service;
- ADR-011: Drizzle files are the sole D1 schema authority;
- ADR-012: persisted campaign shape changes, pack changes, and database changes use separate migration registries.

- [ ] **Step 4: Write the schema and extension guides**

The schema policy must state when to increment `engineSchemaVersion`, how to add a deterministic migration, how to validate before and after, how imports reject future schemas, and how to test a checked-in old fixture. The action guide must give the exact file and registry sequence for adding a generic action without editing client and server switches.

- [ ] **Step 5: Add a factual changelog entry**

List the player projection boundary, developer snapshot separation, server action enforcement, application-service boundary, removal of request-time DDL, module/client split, and completed Phase 1 controls. State whether `engineSchemaVersion` remained 1.

- [ ] **Step 6: Run documentation and unit tests**

Run: `node --test tests/documentation-contract.test.mjs && npm run test:unit`

Expected: PASS.

- [ ] **Step 7: Commit the documentation**

```bash
git add docs CHANGELOG.md tests/documentation-contract.test.mjs
git commit -m "docs: record trusted core extension and migration policy"
```

## Task 12: Execute the Release 2.1 verification and deployment gate

**Files:**

- Modify only if verification finds a source defect.
- Verify: all `tests/`, production build, artifact validation, agent preview, and owner-only checkpoint deployment.

**Interfaces:**

- Consumes: the completed Release 2.1 implementation.
- Produces: a verified production checkpoint and a Release 2.1 implementation report.

- [ ] **Step 1: Run static scenario-leakage and state-boundary scans**

Run:

```bash
rg -n -i "navy|jag|congress|diplomat|state department" src app --glob '!src/scenario/registry.ts'
rg -n "CampaignState" src/client app/components/simulation src/modules
rg -n "CREATE TABLE|CREATE INDEX|ALTER TABLE|DROP TABLE" src app
rg -n "orchestrateAI|AIAdapter" app src --glob '!src/ai/**' --glob '!src/application/simulation-service.ts'
```

Expected: no scenario-domain branch in core/application/client code; no authoritative `CampaignState` import in browser code; no request-time DDL; no scattered AI invocation.

- [ ] **Step 2: Run the complete automated gate**

Run: `npm test && npm run lint && npm run validate:artifact`

Expected: all unit, contract, rendered HTML, build, lint, and artifact checks pass.

- [ ] **Step 3: Run agent preview interaction QA**

Exercise:

1. open the start screen after bootstrap;
2. create a Custom Sandbox campaign;
3. refresh and resume it;
4. prepare then discard an action;
5. prepare and commit a consequential action with explicit confirmation;
6. retry the same request and verify no duplicate visible record;
7. start, conduct, and close a live scene;
8. advance time and inspect a due dependency;
9. enter Developer Mode and verify diagnostics load only then;
10. export and import the campaign;
11. repeat the primary shell, preparation, and live-scene flows at phone width.

Expected: no broken or inert control, no hidden/debug data in normal play, preserved reversible work after a simulated stale conflict, and a usable phone layout.

- [ ] **Step 4: Create the owner-only checkpoint deployment**

Use the Sites checkpoint lifecycle after the build and preview gates. Do not widen the current owner-only access policy.

- [ ] **Step 5: Verify deployment status and production behavior**

Confirm the checkpoint reaches terminal `succeeded`, then verify recent production request logs contain successful bootstrap, campaign open, create, commit, developer snapshot, export, and import responses with no startup D1 timeout.

- [ ] **Step 6: Publish the implementation report**

Report:

1. completed Release 2.1 functionality;
2. preserved campaign version and any migrations applied;
3. projection and hidden-state boundaries;
4. persistence and file-storage status;
5. AI adapter status;
6. automated and manual verification results;
7. deferred Release 2.2 items;
8. any remaining compromise that threatens later expansion.

## Release 2.1 exit checklist

- [ ] Normal campaign payloads expose only `PlayerCampaignProjection`.
- [ ] Developer diagnostics load only through `DeveloperSnapshot`.
- [ ] Hidden GM values appear in neither projection.
- [ ] Every consequential action resolves through the canonical action registry.
- [ ] Confirmation, required fields, authority, access, and scene state are server-enforced.
- [ ] The HTTP route performs no domain mutation or persistence sequence.
- [ ] Correspondence, document, and scene mutations are isolated domain services.
- [ ] Normal D1 requests execute no DDL.
- [ ] Schema-1 campaign fixture imports and exports successfully.
- [ ] Existing idempotency, state-conflict, event-log, scheduler, and AI-boundary tests still pass.
- [ ] All four installed Scenario Packs create and operate without kernel special cases.
- [ ] Browser code imports only projection types.
- [ ] Existing inert controls are functional or honestly disabled.
- [ ] Desktop and phone workflows pass interaction QA.
- [ ] Production checkpoint is verified before Release 2.2 begins.
