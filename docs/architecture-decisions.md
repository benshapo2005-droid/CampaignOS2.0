# Simulation OS Architecture Decisions

## ADR-001: Scenario Packs are data, not core branches

The Phase 1 engine loads the attached Navy JAG Career, Congressional Office, Diplomatic Crisis, and Custom Sandbox manifests through one registry. Navigation, action labels, handlers, roles, and initial time come from pack data. Generic handlers such as `sendMessage`, `submitDocument`, and `startScene` are shared by every pack.

## ADR-002: One campaign snapshot, one event history

D1 stores the complete versioned authoritative campaign snapshot. The snapshot owns one `eventLog`; Home activity and Timeline are projections of it. Dependencies, scheduled events, and action receipts remain typed state, not parallel audit histories.

## ADR-003: Conditional writes enforce optimistic concurrency

Every commit carries `expectedVersion` and an idempotency key. The database write succeeds only when the stored version matches. Exact replays return the prior receipt before stale-version validation; a changed payload using the same key is rejected.

## ADR-004: Hidden GM state uses a separate server table

Player-visible campaign state and GM-only state are stored in separate D1 tables with the same ownership boundary. Ordinary load and export operations never query or serialize the hidden table. Only the server-side Director context assembler may receive it.

## ADR-005: Background work degrades to catch-up

Phase 1 does not claim true background workers. Consequences are durably queued with a causal event ID and duplicate fingerprint. Campaign open and explicit time advance process eligible due events once.

## ADR-006: AI is centralized and proposal-only

The orchestrator exposes logical model roles for Director, Scene Actor, Work Assistant, and Open Action Interpreter. Sites does not currently expose a configured native model runtime to this build, so a deterministic adapter demonstrates the contract. Its output is validated and cannot contain an authoritative state patch or player dialogue.

## ADR-007: R2 is the file boundary

R2 is bound through a replaceable file adapter. Phase 1 documents are structured campaign records; binary uploads, attachment lifecycle, and file retrieval UI can be added without changing the kernel.

## ADR-008: Player and developer projections are explicit read models

Authoritative `CampaignState` never crosses the normal browser boundary. Normal play receives an allowlisted `PlayerCampaignProjection`; diagnostics require a separate, explicit `DeveloperSnapshot` request. Both projections are built field by field and return detached copies. Hidden GM values are excluded from both.

## ADR-009: One action definition controls preparation and commitment

`resolveActionDefinition` is the canonical contract for an action's handler, required fields, authority rule, confirmation requirement, time cost, writable fields, server-generated fields, scene requirement, and preparation link. The client derives its preparation descriptor from that definition. The kernel invokes `validateActionCommand` against the same definition before mutation.

## ADR-010: HTTP is a transport boundary

The simulation route authenticates, parses a command, delegates to `SimulationApplicationService`, and maps stable application errors to HTTP. Campaign opening, catch-up, optimistic persistence, idempotent replay recovery, AI context assembly, import, export, and diagnostics live outside the route.

## ADR-011: Drizzle migrations are the sole D1 schema authority

Request paths never run DDL. Checked-in Drizzle SQL creates and changes D1 structures during deployment. The persistence adapter performs a read-only health check and reports `D1_SCHEMA_UNAVAILABLE` when required structures are absent. It does not attempt an in-request repair.

## ADR-012: Campaign, Scenario Pack, and D1 changes migrate separately

A persisted campaign shape change uses the engine campaign migration registry and may increment `engineSchemaVersion`. A Scenario Pack data change increments the pack version and uses a Scenario Pack migration when old pack-bound state needs transformation. A relational database change uses a D1 migration. One migration type must not be used as a substitute for another.

## ADR-013: Public action metadata and server executors are separate registry views

Scenario Packs and the client may inspect typed action metadata, but executable domain handlers remain server-only. The kernel resolves the same handler ID against the server executor registry. Verified builds test that domain services and trusted dependency-resolution code do not enter browser assets. This boundary is the foundation for Phase 2.3 world resolvers and Phase 2.4 AI tools.

## ADR-014: Stable internal owners use verified aliases

Campaigns, hidden state, and files are owned by an internal owner ID. Trusted Sites identity evidence maps to that owner through `owner_aliases`; first access claims legacy email-owned rows in one bounded D1 batch. Local preview identity is isolated. Sites currently documents verified email but not an immutable account identifier, so Developer Mode discloses that a later email change still requires an immutable platform ID or administratively verified alias.

## ADR-015: D1 owns file lifecycle metadata and R2 owns bytes

File metadata transitions through pending, available, failed, and deleted states in D1. R2 receives opaque owner-and-campaign-scoped object keys. Upload finalization is compensating: if metadata cannot become available after the object write, the object is deleted. Every list, download, and delete checks campaign ownership before reading metadata or R2. File metadata remains outside `CampaignState`, allowing Phase 2.5 attachment and version workflows without an engine-schema migration.

## ADR-016: Capability probes are read-only and sanitized

D1 health uses a read query and R2 health uses `head` on an opaque absent key. Request paths never create schema or write sentinel objects. Developer Mode receives adapter name, active/degraded/unavailable level, sanitized status, check time, and known limitations, never resource names, exception details, credentials, or hidden state.

## ADR-017: Scenario Pack identity is an exact ID-and-version contract

The installed Scenario Pack registry permits multiple versions of one pack to coexist, rejects duplicate ID-and-version identities, and validates that every installed pack ID has exactly one installed explicit default with no defaults for unknown IDs. Opening, importing, projecting, and executing a campaign resolves the exact stored `scenarioPackId` and `scenarioPackVersion`; an unavailable version fails closed and is never silently upgraded, downgraded, or migrated. New campaign creation uses the registry's validated pack-ID-to-default-version metadata rather than array order or semantic-version inference. Client catalogs retain all installed versions for exact reopen, mark the validated default, and expose only default entries on creation surfaces.

This foundation PR keeps Navy JAG Career `0.1.0` as its creation default, alongside the `0.1.0` defaults for Congressional Office, Diplomatic Crisis, and Custom Sandbox. Navy JAG `0.2` content and any default-version switch belong to the later content PR after this foundation is accepted.

## ADR-018: Rich Scenario Pack behavior is declarative and server-only

An optional typed rich seed may declare records, knowledge, relationships, dependencies, scheduled consequences, and scene profiles. Creation validates the complete cross-reference graph, then hydrates deterministic campaign-scoped IDs, minute-offset timestamps, and resolved links. Packs without rich content retain the existing generic fallback seed byte for byte.

Objectives are finite `allOf` declarations evaluated by the server against authoritative state. The supported predicates are `record_status`, `event_committed`, `interaction_with`, and `dependency_status`; dependencies determine `locked`, `active`, and `completed` status. Player projections contain only the derived progress summary and safe objective text, never predicates, dependency edges, or seed keys.

Scheduled execution uses a finite rule dispatch table. Only registered rule IDs may execute, and scheduled payloads, fingerprints, receipts, and future consequences remain authoritative. Deterministic scene profiles are selected from the exact pack and committed transcript history on the server. Future profile lines stay outside native and legacy catalogs, player DTOs, and Godot caches until a selected line becomes ordinary committed player-visible dialogue.

## Foundation PR boundary

The local demo remains reset-on-exit and memory-backed, and the React/Vinext interface remains frozen as a behavioral reference. This PR adds no Navy JAG `0.2` content, owner-alpha task or matter actions, persistence, AI-provider integration, deployment, live-resource access, signing, or distribution. The immutable `baseline/sites-v3-d4770f0` tag and its historical 148-path evidence remain unchanged.

## Phase boundaries preserved after 2.2

- Phase 2.3 adds causal eligibility and trusted dependency outcome resolvers through the registries established here. It does not replace persistence or bypass the canonical event log.
- Phase 2.4 replaces or supplements the deterministic AI adapter through the existing orchestration port. AI remains proposal-only.
- Phase 2.5 deepens calendar, files, matters, task, and record workflows on the domain services and metadata lifecycle established here.
