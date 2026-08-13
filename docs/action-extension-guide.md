# Generic Action Extension Guide

An action extension is generic engine capability. Scenario Packs declare when and how they expose it. Do not add a scenario-name conditional to the kernel, domain services, application layer, AI layer, or UI.

## Add a new generic action

1. Add the handler ID and generic metadata in `src/registries/action-metadata.ts`. Declare whether it is consequential, its required fields, confirmation requirement, scene requirement, client-writable fields, server-generated fields, time cost, preparation kind, and authority rule.
2. Add a deterministic domain service under `src/domain/`. The service receives campaign state plus a validated commit request and returns affected IDs, created IDs, a public event payload, and scheduled consequences. It must not persist, call AI, or append a competing history.
3. Bind that service method to the same handler ID in the server-only `src/registries/action-handlers.ts` executor view. Do not add a kernel or HTTP switch. The kernel remains responsible for exact replay, stale-version rejection, validation, one event append, version advancement, clock cost, scheduled fingerprint deduplication, and receipt creation.
4. If the action has a preparation phase, declare `commitActionId` in Scenario Pack data. The browser calls `getPreparationDescriptor`, which derives from `resolveActionDefinition`; it must never search for a vaguely compatible commit action.
5. Add only the stable UI tool needed for the preparation kind. Consequential UI controls always reach an explicit review screen and send `confirmed: true` only after player confirmation.
6. Add runtime Scenario Pack validation for any new declarative fields or renderer requirements.
7. Add tests for required fields, confirmation, authority, forbidden server fields, exact replay, changed-payload idempotency conflict, domain mutation shape, projection safety, and every installed pack.
8. If the handler introduces a new server symbol, extend the built-artifact boundary test so its implementation cannot enter browser bundles.

## Authority and AI rules

`validateActionCommand` runs server-side using the resolved definition. Unknown authority rules fail closed. Browser data never satisfies a server-generated field unless the application service supplies it through a trusted internal field list.

AI may interpret an open action, draft material, play an NPC or environment response, or propose Director attention. AI may not send, submit, approve, schedule, resolve a dependency, write player dialogue, or patch authoritative state. If AI supports an action, deterministic validation and explicit commitment still control mutation.

## Migration review

Adding a handler normally does not require a campaign migration. Add one only if the persisted campaign shape changes. Increment the Scenario Pack version when pack declarations change. Add a D1 migration only when relational storage changes.
