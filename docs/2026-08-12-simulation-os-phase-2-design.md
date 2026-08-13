# Simulation OS Phase 2 Design

**Status:** Approved direction, detailed design prepared for implementation review  
**Date:** 2026-08-12  
**Authoritative inputs:** Simulation OS specification package, Phase 1 implementation, Phase 1 production behavior, and Phase 1 test suite

## 1. Phase 2 objective

Phase 2 converts the functional Phase 1 vertical slice into a dependable platform foundation that can support years of new Scenario Packs, modules, records, world rules, AI capabilities, migrations, and storage changes without pushing scenario-specific behavior into the core.

The phase is deliberately foundation-first. It corrects the highest-risk architectural boundaries before adding more autonomous-world and AI behavior. Each release must leave the product usable, preserve existing campaigns, and produce a separately testable improvement.

## 2. Phase 1 findings that determine the plan

### Foundations to preserve

1. The four installed Scenario Packs are loaded through a shared registry. No JAG, congressional, or diplomatic scenario branch appears in the simulation kernel.
2. The authoritative campaign snapshot contains one canonical event log. Timeline and recent activity are projections rather than separate histories.
3. Consequential commits use optimistic state versioning and idempotency receipts. Exact retries do not create duplicate records or events.
4. Scheduled events contain causal event IDs and duplicate fingerprints. Catch-up processing is used honestly because true background workers are unavailable.
5. Hidden GM data is stored in a separate D1 table and is excluded from ordinary campaign exports and ordinary player AI contexts.
6. AI calls enter through one orchestration layer with Director, Scene Actor, Work Assistant, and Open Action Interpreter roles. The deterministic Phase 1 adapter is explicit about being degraded.
7. D1, R2, authentication, scheduler, and AI boundaries already exist as interfaces, providing usable seams for Phase 2.

### Risks to correct first

1. `projectForPlayer()` returns a clone of the complete authoritative campaign. The browser therefore receives action receipts, scheduled-event internals, validation failures, and other diagnostic data even during normal play.
2. The server route, kernel action switch, and client preparation mapping each contain part of the action contract. These mappings can drift.
3. Required fields, authority rules, prerequisites, live-scene requirements, and explicit confirmation are not all enforced by the server commit path.
4. Domain behavior for correspondence, documents, scenes, dependencies, and follow-ups is concentrated in `src/kernel/actions.ts` rather than isolated domain services.
5. D1 migrations and request-time `CREATE TABLE IF NOT EXISTS` statements both act as schema authorities.
6. Campaign import and Scenario Pack validation are structural but shallow. Invalid nested records can cross a persistence boundary.
7. Campaign ownership currently uses email even though the runtime provides a stable authenticated account identifier. Changing identifiers without an alias migration would orphan existing campaigns.
8. The client application component owns application state, network requests, start screens, shell navigation, all modules, preparation UI, live scenes, and Developer Mode.
9. Several modules are demonstrations rather than complete workflows, especially Matters, Calendar, Files, and task management.
10. The scheduler resolves generic dependencies when a clock becomes due, without enough checks for actor eligibility, blockers, uncertainty, or a material player interruption.

## 3. Phase 2 release structure

Phase 2 is divided into five releases. Each one is deployable on its own.

| Release | Purpose | Primary outcome |
|---|---|---|
| 2.1 Trusted Core | Correct boundaries and contracts | The browser receives only a player projection; every commit is validated by one server-side action pipeline. |
| 2.2 Replaceable Platform | Separate orchestration, domain behavior, persistence, and migrations | New modules, actions, and backends can be added without enlarging one route or one kernel file. |
| 2.3 Autonomous World | Add causal world rules and richer asynchronous resolution | NPCs and institutions operate independently without random content quotas or instant external outcomes. |
| 2.4 Validated AI | Connect native AI when available through typed, recoverable orchestration | AI adds interpretation and scene depth but remains proposal-only and cannot bypass validation. |
| 2.5 Operational Depth | Make the operating portal substantially playable | Matters, records, files, calendar, delegation, review, and scenes become connected professional workflows. |

The Scenario Builder is a Phase 3 candidate. Phase 2 creates the exact validation and registry infrastructure the Builder must consume, but does not introduce a second builder-specific pack format.

## 4. Target architecture

### 4.1 Server-side state model

`CampaignState` remains the authoritative persisted aggregate. It is never serialized directly to normal browser routes after Release 2.1.

Three explicit read models replace the current broad payload:

```ts
export type PlayerCampaignProjection = {
  engineSchemaVersion: number;
  campaignId: string;
  title: string;
  scenarioPackId: string;
  scenarioPackVersion: string;
  stateVersion: number;
  clock: SimulationClock;
  player: PlayerIdentity;
  navigation: ScenarioModule[];
  records: PlayerVisibleRecords;
  knowledge: PlayerVisibleKnowledgeItem[];
  relationships: Record<string, { evidence: string[] }>;
  activeScene: PlayerVisibleScene | null;
  settings: CampaignSettings;
  timeline: CanonicalEvent[];
  dependencySummaries: PlayerDependencySummary[];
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
  validationFailures: ValidationFailure[];
  capabilities: CapabilityReport;
  hiddenStateBoundary: HiddenStateBoundaryReport;
};

export type CampaignSummaryProjection = {
  id: string;
  title: string;
  scenarioPackId: string;
  scenarioPackVersion: string;
  stateVersion: number;
  simulatedAt: string;
  updatedAt: string;
};
```

The normal campaign endpoint returns `PlayerCampaignProjection`. Developer Mode fetches `DeveloperSnapshot` only after the player explicitly enters that separate surface. Hidden GM values are never included in either structure. The Developer Snapshot reports only storage location, protection capability, schema version, counts, and validation status for hidden state.

### 4.2 Application boundary

The HTTP route becomes a transport adapter. It parses the request, authenticates the actor, calls an application service, and maps typed errors to responses.

```ts
export interface SimulationApplicationService {
  listCampaigns(actor: AuthenticatedActor): Promise<SimulationBootstrap>;
  createCampaign(actor: AuthenticatedActor, command: CreateCampaignCommand): Promise<PlayerCampaignProjection>;
  openCampaign(actor: AuthenticatedActor, campaignId: string): Promise<PlayerCampaignProjection>;
  commit(actor: AuthenticatedActor, command: CommitCommand): Promise<CommitResponse>;
  advanceTime(actor: AuthenticatedActor, command: AdvanceTimeCommand): Promise<AdvanceResponse>;
  requestAI(actor: AuthenticatedActor, command: AICommand): Promise<AIProposal>;
  getDeveloperSnapshot(actor: AuthenticatedActor, campaignId: string): Promise<DeveloperSnapshot>;
  exportCampaign(actor: AuthenticatedActor, campaignId: string): Promise<string>;
  importCampaign(actor: AuthenticatedActor, serialized: string): Promise<PlayerCampaignProjection>;
}
```

The service owns the transaction sequence, optimistic save, replay recovery, catch-up on open, player projection, and optional Director evaluation. It does not own correspondence, document, or scene rules.

### 4.3 Canonical action registry

Every action is resolved into one executable definition before validation:

```ts
export type ResolvedActionDefinition = {
  id: string;
  label: string;
  category: ActionCategory;
  handlerId: ActionHandlerId;
  recordTypes: string[];
  requiredFields: string[];
  validatorId: ActionValidatorId;
  authorityRuleId: string | null;
  timeCostMinutes: number;
  explicitConfirmation: boolean;
  aiAssistAllowed: boolean;
  liveSceneRequirement: "required" | "forbidden" | "either";
};
```

Scenario Packs continue to define the declarative action fields. The engine registry supplies generic handler and validator implementations. A pack cannot embed executable code, call persistence, or replace a core handler.

The client receives a preparation descriptor derived from the same resolved definition. Client code no longer remaps `draft_*` actions to `send_*` actions by convention.

### 4.4 Commit pipeline

The Release 2.1 commit pipeline follows this exact order:

1. Parse and canonicalize the command.
2. Load the authoritative campaign and installed Scenario Pack.
3. Calculate the request fingerprint.
4. Return the stored receipt for an exact idempotent replay.
5. Reject reuse of the key with a changed fingerprint.
6. Validate the expected state version.
7. Resolve the action definition.
8. Validate category and explicit confirmation.
9. Validate required fields and payload schema.
10. Validate role authority, access tags, prerequisites, record-type compatibility, and live-scene state.
11. Call one deterministic domain handler.
12. Append exactly one canonical action event.
13. Create deterministic derived records and scheduled consequences.
14. Advance authoritative time according to the action definition.
15. Store the idempotency receipt inside the same authoritative mutation.
16. Persist with an optimistic conditional write.
17. Return a player projection and public receipt summary.
18. Optionally request a proposal-only Director interpretation after the commit succeeds.

Confirmation is part of the command, not merely a modal in the browser:

```ts
export type CommitCommand = {
  campaignId: string;
  actionId: string;
  expectedVersion: number;
  idempotencyKey: string;
  confirmed: boolean;
  payload: Record<string, unknown>;
};
```

### 4.5 Domain services and rules

Domain services produce deterministic mutation results and never persist independently:

```ts
export type DomainMutationResult = {
  affectedIds: string[];
  createdIds: string[];
  publicEventPayload: Record<string, unknown>;
  scheduledConsequences: ScheduledEventDraft[];
};
```

Initial services:

- `CorrespondenceService`: immutable received records, draft/send separation, reply/forward linkage, response dependencies.
- `DocumentService`: living drafts, immutable submitted versions, review dependency, provenance, attachments.
- `SceneService`: start, player turn plus validated NPC response, close, structured interaction record, relationship evidence, exchanged records, follow-ups.
- `TaskService`: create, delegate, block, complete, link to sources, dependency linkage.
- `CalendarService`: propose schedule, commit schedule, reschedule/cancel, conduct as a separate scene or action.
- `DependencyService`: create, update, resolve, cancel, expose player summaries without leaking resolver internals.

Rule registries are composable and generic:

- authority rules consume role authority/access tags and the selected record;
- prerequisite rules consume campaign state and action context;
- world eligibility rules consume causal source, actor, phase, recent history, cooldown, workload, and duplicate fingerprint;
- interruption rules determine whether clock compression must stop for player input.

### 4.6 Persistence and migration discipline

D1 remains Phase 2's authoritative structured store. R2 remains the binary file store. Browser storage remains limited to device-local display preferences and reversible unsent form state.

Release 2.1 removes request-time schema creation. Drizzle SQL migrations become the only production schema authority. Application startup verifies required schema metadata and returns a clear capability failure instead of trying to rewrite the database during a normal request.

Campaign state migrations and database migrations remain distinct:

- D1 migrations change tables and indexes.
- Campaign migrations transform versioned `state_json`.
- Scenario Pack migrations transform pack-owned identifiers and defaults.

Each campaign migration must define `id`, `fromVersion`, `toVersion`, deterministic transform, post-transform validation, and migration record. Imports reject unknown future engine versions and unavailable pack versions with a useful recovery message.

### 4.7 Identity migration

The authentication adapter will prefer `oai-authenticated-user-id` when present and retain email as a verified alias. Existing campaigns are owned by email, so the transition must not simply replace `actor.id`.

Release 2.2 adds an `owner_aliases` table and resolves all known owner keys for a signed-in user. The first successful access through the new stable ID claims matching legacy-email rows in one controlled migration. Ownership checks remain entirely server-side. Local preview identity remains isolated from production identities.

### 4.8 AI authority and provenance

The AI adapter remains provider-independent:

```ts
export interface AIAdapter {
  generate<TOutput>(request: TypedAIRequest<TOutput>): Promise<TypedAIResult<TOutput>>;
}
```

Every logical role receives a schema, context policy, timeout, and retry policy. Outputs include provider-neutral provenance:

```ts
export type AIProvenance = {
  role: AIRole;
  adapter: string;
  requestId: string;
  generatedAt: string;
  contextFingerprint: string;
  schemaVersion: number;
};
```

AI output remains one of: observation, draft, proposal, NPC/environment turn, or suggested structured signals. It never persists directly. Scene Actor output is validated before the Scene Service incorporates the NPC/environment response. Statements become `REPORTED` by default, never `FACT` merely because an NPC or model asserted them.

If native AI is unavailable or fails, deterministic workflows continue, no committed state is lost, and the user can retry the AI-only step without replaying a consequential commit.

### 4.9 World simulation

A world rule is declarative pack data resolved against generic engine registries:

```ts
export type WorldRule = {
  id: string;
  trigger: string;
  prerequisiteRuleIds: string[];
  eligibleActorRuleId: string;
  causalSourceTypes: string[];
  cooldownMinutes: number | null;
  duplicateFingerprintTemplate: string;
  statePreconditionRuleIds: string[];
  resolverId: string;
  visibility: "player" | "developer";
  aiTexturePolicy: "none" | "optional" | "required";
};
```

Catch-up processing evaluates due events chronologically and produces a batch summary for routine changes. It stops before a material irreversible choice, a live-scene-worthy interruption, an authority conflict, a new hard deadline requiring action, or missing information only the player can provide.

A due date never guarantees success. Dependency resolution must consider the responsible actor, blockers, workload, institutional process, evidence state, and pack rule. The result may be resolved, delayed, denied, partially fulfilled, superseded, or cancelled.

No rule creates content because a day passed or because a quota has not been filled.

### 4.10 Client architecture

`SimulationApp.tsx` becomes a thin application composition root. The client is separated into:

```text
app/components/simulation/
  SimulationApp.tsx
  SimulationShell.tsx
  start/
  wizard/
  preparation/
  scenes/
  developer/
  shared/

src/client/
  api.ts
  types.ts
  useSimulationController.ts
  useReversibleDraft.ts

src/modules/
  registry.tsx
  home/
  inbox/
  work/
  matters/
  people/
  calendar/
  files/
  timeline/
  director/
```

The module renderer registry maps pack renderer IDs to reusable components. Packs choose, rename, hide, and order modules; they do not import client components directly.

Reversible drafts remain client-side until committed. On a state conflict, the latest projection is fetched while the local draft is preserved and marked for reconsideration.

### 4.11 Developer Mode

Developer Mode remains visibly separate from play and is loaded on demand. It contains:

- engine, pack, and state versions;
- canonical event history;
- scheduled events and duplicate fingerprints;
- dependency records;
- idempotency receipts;
- campaign and pack migration history;
- state and pack validation failures;
- adapter capability and degradation report;
- hidden-state boundary report without hidden values;
- import/export and validation tools;
- AI role configuration and recent provenance, without model secrets or hidden prompts.

Developer Mode never changes campaign state through a generic JSON editor. Any diagnostic repair is a separately defined, validated administrative action.

## 5. Detailed release scope

### Release 2.1: Trusted Core

Deliverables:

1. Explicit player, campaign-summary, and developer projections.
2. Separate developer snapshot endpoint and lazy Developer Mode loading.
3. Canonical action registry and server-side confirmation, required-field, authority, access, category, record-type, and scene validation.
4. Application service wrapping load, catch-up, commit, save, retry, projection, import, and export.
5. Deep runtime campaign, action, event, Scenario Pack, and import validation.
6. Request-time D1 schema creation removed.
7. Migration tests using a checked-in schema-1 campaign fixture.
8. State-conflict responses that preserve the browser's reversible preparation.
9. Component and module-registry extraction sufficient to prevent further growth of the monolithic client.
10. Production startup and API error states that distinguish authentication, unavailable storage, validation failure, stale state, and AI-only failure.

Acceptance criteria:

- Normal campaign responses contain no `scheduledEvents`, `actionReceipts`, `validationFailures`, or developer-only events.
- No API caller can bypass explicit confirmation or authority validation.
- The same action definition drives preparation metadata and commit validation.
- Existing schema-1 campaigns load unchanged or migrate deterministically with recorded history.
- D1 requests execute no schema-definition statement.
- Four distinct Scenario Packs still create, save, open, export, import, and commit through the same codepath.

### Release 2.2: Replaceable Platform

Deliverables:

1. Correspondence, Document, Scene, Task, Calendar, and Dependency domain services.
2. Typed action-handler, validator, authority-rule, prerequisite-rule, module-renderer, and migration registries.
3. Stable-account ownership with verified legacy email aliases.
4. Persistence transactions or bounded atomic batches for campaign plus hidden-state changes.
5. Stored file metadata lifecycle and signed/authorized file retrieval through the R2 adapter.
6. Capability health reporting that does not mutate resources.
7. ADRs documenting registry extension, state projection, owner migration, and file lifecycle.

Acceptance criteria:

- The HTTP route contains no domain-specific state mutation.
- Adding a generic action handler requires one registry entry, one service method, and tests, not coordinated edits across server and UI switches.
- Existing campaign ownership survives the identity migration.
- A replacement in-memory persistence adapter can pass the same application-service contract tests as D1.

### Release 2.3: Autonomous World

Deliverables:

1. Typed world-rule and dependency-resolver schemas.
2. Eligibility pipeline covering causal source, actor, phase, prerequisites, knowledge/access, cooldown, duplicate fingerprint, workload, and state preconditions.
3. Dependency outcomes including resolved, delayed, denied, partial, superseded, and cancelled.
4. Material-interruption detection that halts clock compression.
5. Routine catch-up summaries derived from canonical events.
6. NPC and organization schedules, goals, responsibilities, and continuity data as pack-defined structures.
7. Long-horizon deterministic tests with seeded randomness only where an eligible rule permits variation.

Acceptance criteria:

- No autonomous visible event lacks a causal chain.
- Advancing time alone does not force a new matter, scene, message, or dramatic turn.
- Duplicate consequences remain suppressed across repeated catch-up runs.
- The same world engine operates across at least three structurally distinct packs.
- Catch-up stops before every tested material player decision.

### Release 2.4: Validated AI

Deliverables:

1. Native AI adapter when the runtime exposes a supported server-side model capability; deterministic fallback remains available.
2. Versioned structured schemas for each logical AI role.
3. Purpose-specific context builders with explicit field allowlists and context fingerprints.
4. Timeouts, safe retries, proposal validation, provenance, and degraded-mode UI.
5. Director thresholds tied to consequential events, not navigation frequency.
6. NPC continuity context and structured scene signals.
7. Open Action classification into inspect, prepare, commit, live scene, needs detail, or not authorized.
8. Work Assistant drafts linked to source records and never auto-sent or auto-submitted.

Acceptance criteria:

- Hidden GM state reaches only Director calls whose context policy permits it.
- No AI response contains or applies an authoritative state patch.
- Scene Actor outputs contain no player dialogue or player decision.
- Failed or repeated AI calls cannot duplicate a committed action.
- AI statements enter knowledge as reported, rumor, inference, or unknown unless deterministic evidence validates them.

### Release 2.5: Operational Depth

Deliverables:

1. Inbox reply, forward, analyze, task, follow-up, schedule, and matter-link workflows.
2. Work task lifecycle with ownership, delegation, blockers, dependencies, due dates, completion, and linked records.
3. Matter workspace with overview, facts, issues, evidence, tasks, communications, research, documents, people, and event-log-derived activity.
4. Calendar workflow separating proposed, scheduled, rescheduled, cancelled, and conducted events.
5. File and document lifecycle with R2 attachments, structured metadata, version history, provenance, review, finalization, and submission.
6. People and organization dossiers with player-known interaction evidence and no visible hidden scores.
7. Notebook and provenance-aware Knowledge modules.
8. Rich scene closure with facts, commitments, follow-ups, documents exchanged, relationship signals, and record links.
9. Mobile navigation, preparation, live-scene, record-detail, and Developer Mode layouts designed for phone interaction.
10. Scenario Pack development kit with machine validation, compatibility report, import/export, and a test harness against the shared engine.

Acceptance criteria:

- Every visible control performs a real action or is clearly disabled with an explanation.
- Scheduling and conducting are separate consequential actions.
- Drafting and sending/submitting remain separate.
- Received immutable records cannot be silently overwritten.
- Matters show linked domain projections while activity remains derived from the canonical event log.
- A new conforming Scenario Pack can be installed and played without changing the kernel.

## 6. Version policy

Release 2.1 preserves `engineSchemaVersion: 1` unless the persisted campaign shape changes. Creating projections, services, registries, validators, or route boundaries does not itself justify a campaign schema increment.

The first persisted shape change increments the engine schema to `2` and must include:

1. a deterministic `1 → 2` migration;
2. a schema-1 fixture test;
3. a post-migration validation test;
4. an export checkpoint before transformation when operating on stored campaigns;
5. a migration-history record;
6. import/export round-trip tests for both migrated and newly created campaigns.

Scenario Pack versions remain independent. A pack version change requires a pack migration or an explicit compatibility declaration.

## 7. Testing strategy

### Contract tests

- action registry resolution;
- commit validation ordering;
- idempotent replay before stale-version rejection;
- player-projection field allowlist;
- developer snapshot exclusion of hidden values;
- AI context allowlists;
- domain-service mutation results;
- adapter replacement compatibility.

### Persistence and migration tests

- create/list/load/save with optimistic concurrency;
- no request-time DDL;
- stable-owner and legacy-alias access;
- schema-1 fixture migration;
- unknown-future-schema rejection;
- pack-version mismatch recovery;
- R2 metadata/bytes ownership checks.

### Browser workflows

- create a campaign from each installed pack;
- refresh and resume;
- prepare, discard, revise, commit, retry, and resolve a stale conflict;
- start, conduct, and close a live scene;
- advance time through routine and interrupting scheduled events;
- export, import, and resume;
- enter Developer Mode and verify on-demand diagnostics;
- use primary flows at phone width with keyboard and touch targets.

### Long-horizon tests

- run simulated time across routine periods without forced content;
- verify every autonomous event has a causal source and eligible actor;
- verify cooldown and duplicate suppression;
- verify no pack produces renamed copies of identical generated records;
- verify NPC/organization continuity across interactions and dependencies.

## 8. Release and rollback policy

1. Every release starts with failing contract tests for its new boundary.
2. Each task produces an independently reviewable commit and keeps the product runnable.
3. Database migration SQL is generated, inspected, and checkpointed with source.
4. A migration-affecting deployment includes an export/recovery procedure in Developer Mode before stored campaigns are transformed.
5. The deterministic AI adapter remains available until native AI behavior passes the same orchestration contract tests.
6. The previous production version remains the rollback target for code-only regressions. Persisted migrations must be forward-safe; rollback must not assume destructive schema reversal.
7. No release is complete without deterministic tests, persistence/migration tests, browser workflow tests, AI-boundary tests, and import/export round trips relevant to that release.

## 9. Architectural compromises and explicit limitations

1. D1 continues to store a complete campaign snapshot. This is appropriate for Phase 2 consistency and portability, but very large campaigns may eventually require normalized event and record tables or snapshot-plus-event reconstruction.
2. D1 conditional writes protect campaign state, but multi-resource atomicity across D1 and R2 is not available as one transaction. File workflows must use pending metadata, idempotent object keys, and compensating cleanup.
3. True background workers are not assumed. The durable queue and catch-up processor remain the permanent interface, with background execution treated as a later adapter.
4. Hidden GM state is protected by the server boundary and hosting access policy, not by a separate security service or tenant-specific encryption key.
5. Native AI availability is runtime-dependent. Phase 2 will preserve an honest deterministic fallback rather than place credentials or direct model calls in browser code.
6. The Phase 1 JSON snapshots include diagnostics in the authoritative aggregate. Release 2.1 stops exposing them to the player; moving high-volume receipts and events into normalized tables should wait for measured scale pressure and a dedicated migration.

## 10. Phase 2 completion definition

Phase 2 is complete when Simulation OS is no longer merely a convincing vertical slice. It must be possible to add a Scenario Pack, generic action, module renderer, domain workflow, world rule, AI adapter, campaign migration, or storage adapter through documented registries and contracts; existing campaigns must remain portable; normal browser state must respect player knowledge; and the major operating-portal workflows must be meaningfully usable rather than placeholder views.

## 11. Specification coverage review

| Specification requirement | Phase 2 treatment | Verification |
|---|---|---|
| Scenario-agnostic engine | Preserve pack data boundary in every release; add pack and renderer registries in 2.1 and the pack development kit in 2.5. | Static scenario-leakage scan plus three-or-more-pack contract tests. |
| Inspect → Prepare → Commit → Propagate | Canonical action registry and server enforcement in 2.1; operational workflows in 2.5. | Preparation-discard, explicit-confirmation, stale-state, and propagation tests. |
| Canonical event history | Preserve the existing event log and prohibit domain modules from creating activity histories. | One action event per commit and Timeline/Matter activity projection tests. |
| Idempotency and state versioning | Preserve Phase 1 ordering and add application-service replay recovery in 2.1. | Lost-response retry, changed-payload conflict, and concurrent preparation tests. |
| Authoritative clock and catch-up | Preserve the durable queue in 2.1; add eligibility and material-interruption processing in 2.3. | Duplicate, chronological catch-up, routine compression, and stop-condition tests. |
| Generic asynchronous dependencies | Isolate the service contract in 2.2 and add non-binary outcomes in 2.3. | Resolved, delayed, denied, partial, superseded, and cancelled outcome tests. |
| Live scenes | Protect player dialogue and server-generated NPC fields in 2.1; deepen closure records in 2.5. | Scene Actor authority, retry, elapsed time, facts, commitment, relationship, and follow-up tests. |
| Central AI orchestration | Preserve the logical-role adapter in 2.1 and add typed native AI/fallback execution in 2.4. | Context allowlists, structured-output validation, failure recovery, and no-state-patch tests. |
| State separation and hidden GM boundary | Introduce player and developer read models in 2.1; retain hidden data in server-only D1 access. | Response allowlist and hidden-value serialization scans. |
| Developer Mode | Separate and lazy-load diagnostics in 2.1; add AI provenance and pack tooling later. | Network/response test proving diagnostics are absent from normal play. |
| Replaceable adapters | Move use cases behind the application service in 2.1; add contract-tested implementations and owner migration in 2.2. | In-memory and D1 adapter contract suites. |
| Versioning and migrations | Make migrations the only schema authority in 2.1; add owner and file metadata migrations in 2.2. | Old-fixture migration, future-schema rejection, pack mismatch, and no-request-DDL tests. |
| Operating-portal modules | Complete existing inert controls in 2.1 and deliver connected professional workflows in 2.5. | Browser workflows and control-handler audit. |
| Responsive/mobile use | Correct recovery, preparation, and tabs in 2.1; redesign all primary operational workflows for phone use in 2.5. | Phone-width browser workflow gate with touch-target and focus checks. |
| Continuous development | Focused files, typed registries, ADRs, schema policy, action extension guide, and independent release gates. | Documentation contract and full release checklist. |

Dependencies that remain outside the Site's control are stated rather than hidden: native server-side AI must be exposed by the runtime before the native adapter can replace the deterministic fallback; background execution remains catch-up based until a worker/scheduler capability exists; and additional example packs beyond the four supplied files require either their authoritative pack data or a separately approved pack-authoring effort.
