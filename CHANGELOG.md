# Changelog

## 0.2.0 - 2026-08-12

- Added explicit `PlayerCampaignProjection` and separately requested `DeveloperSnapshot` read models.
- Added deep, path-aware campaign, event, and Scenario Pack validation with a checked-in schema-1 fixture.
- Centralized action metadata, confirmation, required fields, authority, scene rules, and browser/server field ownership in one resolved action contract.
- Extracted correspondence, document, scene, and task mutations into deterministic domain services.
- Added the application-service boundary and reduced the API route to authentication, parsing, delegation, and stable error mapping.
- Removed request-time D1 schema creation; Drizzle migrations are now the sole relational schema authority.
- Added a typed browser controller with lazy Developer Mode loading, recoverable storage and authentication states, conflict-safe draft preservation, and AI-specific errors.
- Replaced preparation guessing and module switches with validated registries.
- Completed Inbox linking, self-created work, functional Matter tabs, and honest deferred file-upload disclosure.
- Kept `engineSchemaVersion` at 1 because the persisted campaign shape did not change.

## 0.1.0 - 2026-08-12

- Added the scenario-agnostic Simulation OS kernel and four attached Scenario Packs.
- Added versioned D1 campaign persistence, separate server-side GM state, and R2 file-storage boundary.
- Added idempotent, state-versioned commit processing and a single canonical event log.
- Added the durable scheduled-event queue, asynchronous dependencies, and catch-up evaluation.
- Added responsive start, wizard, Scenario Library, operating shell, core modules, live scenes, AI Director, Open Action, import/export, and Developer Mode.
- Added the central four-role AI orchestration layer with a clearly disclosed deterministic Phase 1 adapter.
- Added engine schema version 1, the initial D1 migration, migration registry, kernel tests, AI-boundary tests, and architecture decisions.
