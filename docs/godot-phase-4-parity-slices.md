# Godot Phase 4 Parity Slices

## Scope of this PR

This Phase 4 slice adds native, role-safe workflows for:

- live scene start, player turn, authoritative NPC response, and scene close;
- explicit authoritative time advancement with due-event catch-up;
- external dependency request and cancellation;
- document list/read review, plus submission when the active Scenario Pack declares a document action;
- exact pack/version action discovery for all four bundled Scenario Packs.

The native client receives a reduced pack catalog containing display metadata, modules, and resolved action contracts. Pack seeds, roles, authority rules, world rules, AI configuration, themes, and migrations remain server-side.

## Admission and recovery

Every ordinary mutation is prepared against the authoritative campaign version before confirmation. Time advancement has its own explicit two-step review and confirmation. The client retains the action ID, payload, idempotency key, and original expected version across an ambiguous response. A state conflict preserves the draft but discards the prior admission and requires refresh, renewed preparation, and renewed confirmation.

Action-driven time costs and explicit clock advancement now run the same deterministic due-event catch-up logic. Exact retries return the original receipt and do not resolve a dependency twice.

## Acceptance evidence

The automated Navy JAG acceptance loop authenticates through the application boundary, lists and opens a role-safe campaign, starts a scene, commits a player turn with server-produced NPC dialogue, closes the scene, reloads authoritative state, and verifies the resulting interaction and follow-up task.

Godot native contract tests verify that Navy JAG, Congressional Office, Diplomatic Crisis, and Custom Sandbox each expose a compatible scene entry action. The document view reads only sanitized player document fields, and dependencies read only player-safe summaries.

## Deliberately deferred

React remains frozen. Files and document upload, import/export, encrypted owner backup/restore, developer diagnostics, broader module parity, distribution, Access configuration, backend deployment, staging, production, and React retirement remain separate reviewed work. This PR does not access or mutate live Sites, D1, R2, staging, or production resources.
