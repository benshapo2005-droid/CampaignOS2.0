# Local Authoritative Godot Demo Design

**Date:** 2026-08-13

**Repository:** `benshapo2005-droid/CampaignOS2.0`

**Product:** Simulation OS

**Status:** Approved architecture and operational design; implementation pending

**Prerequisite:** Phase 4 PR #6 must be reviewed, exact-head squash-merged, and green on `main` before implementation begins

## 1. Objective

Provide a Windows-first, locally runnable Simulation OS demo that exercises the real Godot-to-TypeScript authoritative boundary without deploying a backend or connecting to any live resource. The first release is intentionally ephemeral: every server launch starts from the same deterministic Navy JAG seed, and stopping the server discards all changes. Encrypted local saving is a separate later phase.

The demo is an acceptance environment for the migration, not an alternative product architecture. The Godot client remains non-authoritative, while identity, projections, validation, preparation, concurrency, idempotency, clocks, deterministic simulation behavior, and committed state remain on the local TypeScript backend.

## 2. Fixed decisions

- Godot 4.7.1 Standard, typed GDScript, 2D `Control` scenes, and Windows x86-64 remain pinned.
- The demo backend listens only on `127.0.0.1:8788` and refuses non-loopback use.
- The client uses HTTPS/JSON contracts in production and the same JSON contracts over loopback HTTP in the local demo.
- The demo uses the real `/api/v1/simulation` handlers and application services rather than duplicating domain behavior in GDScript.
- The demo actor is fixed and local. Cloudflare Access is not contacted or simulated.
- Campaign and hidden state use memory-only persistence seeded at process start.
- AI behavior is deterministic and local. No OpenAI or other provider call is permitted.
- State resets whenever the demo server stops or restarts.
- The existing React interface remains frozen and present.
- No Sites, Cloudflare, D1, R2, staging, production, or live project is accessed or mutated.
- No deployment, release, installer, signing, or public distribution is included.

## 3. Alternatives considered

### 3.1 Loopback authoritative demo — selected

A small local Node server adapts real HTTP requests to the repository's injectable v1 route handlers and existing authoritative services. This provides the highest confidence because it tests the actual client/server seam, role-safe DTOs, concurrency rules, and retry behavior while staying entirely local.

### 3.2 Godot-only fixture mode — rejected

Returning canned responses inside Godot would be simpler, but it would bypass the authoritative backend and could allow the client behavior to diverge from the real API. It would demonstrate screens rather than the migrated system.

### 3.3 Local Cloudflare emulation — deferred

Running the full Cloudflare development stack would be closer to deployment, but it adds D1/R2 and platform configuration before those parity slices are ready. It is better suited to a later staging gate.

## 4. Component design

### 4.1 Local demo server

Add a dedicated entry point under `tools/local-demo/` that uses the Node standard HTTP server. It will:

1. bind explicitly to `127.0.0.1:8788`;
2. expose a minimal unauthenticated loopback health endpoint;
3. translate Node HTTP requests into standard `Request` objects;
4. route `/api/v1/simulation` through the existing injectable v1 handler contract;
5. inject a fixed `AuthenticatedActor` with `source: "local_preview"`;
6. construct `DefaultSimulationApplicationService` with memory-only adapters;
7. seed one deterministic Navy JAG campaign before reporting ready;
8. use a deterministic AI adapter for scene dialogue and proposals;
9. return the existing v1 envelopes and typed errors unchanged; and
10. close cleanly on launcher shutdown or console interruption.

The injectable simulation handler factory is currently co-located with the Next route's production D1/R2 composition root. Implementation must extract that factory into an infrastructure-neutral application module. The Next route will import the factory and retain its production composition; the local server will import the same factory and inject only local dependencies. This is a composition-boundary move, not a change to the v1 contract.

The local server must not import production route singletons or production persistence/file-storage adapters. It will reject unsupported paths and methods with typed, non-retryable responses.

### 4.2 Deterministic seed and adapters

The seed is a versioned fixture committed under `fixtures/local-demo/`. It contains the minimum authoritative Navy JAG state needed for the supported workflows and a corresponding hidden-state record used only by the backend.

Startup creates a fresh `MemoryPersistenceAdapter`, resolves the fixed local actor, and imports or creates the seed through application-level behavior. Tests must not reach into adapter internals to construct an impossible state.

The deterministic AI adapter returns stable typed results derived from the admitted request and fixture data. It performs no network I/O, reads no environment credentials, and does not expose hidden state in player-visible output.

The existing catch-up clock scheduler remains authoritative. Request IDs and initial fixture timestamps use deterministic test factories where reproducibility matters; runtime idempotency keys remain unique per client draft.

### 4.3 Godot demo capability

Add a separate Godot export preset with a custom `local_demo` feature and a visibly distinct product name such as `Simulation OS Local Demo`. The ordinary `Windows Desktop` export remains unchanged and does not contain an enabled demo path.

When and only when `OS.has_feature("local_demo")` is true, the sign-in screen may show `Start Local Demo`. Activating it installs a memory-only placeholder bearer token in the existing OAuth session and connects to the fixed loopback API URL. The local server ignores the bearer value and supplies its own fixed actor. The placeholder is never written to disk and must not be accepted by production authentication.

The production export must continue to require the Cloudflare Access browser flow. An environment variable alone must never enable demo authentication.

The client continues to use the existing API client, DTO decoder, state model, preparation/confirmation flow, original expected version, idempotency key retention, reconnect-before-commit behavior, and role-safe caches.

### 4.4 Windows launcher and local artifact

Provide a PowerShell launcher and a thin double-clickable command wrapper. The launcher will:

1. locate the repository-local demo backend and the locally built Godot executable;
2. verify the pinned Node and Godot prerequisites or print exact setup guidance;
3. fail clearly if port `8788` is already occupied;
4. start the backend without opening a visible second console where practical;
5. poll the loopback health endpoint with a bounded timeout;
6. launch the `local_demo` Godot export only after the backend is ready;
7. stop the backend when the Godot process exits; and
8. return a nonzero exit code when startup, readiness, or either process fails unexpectedly.

The generated local bundle belongs in a gitignored artifact directory. It contains the unsigned `.exe`, `.pck`, launcher, and concise local instructions. It is not uploaded to GitHub Actions, attached to a release, signed, installed system-wide, or distributed.

## 5. Supported acceptance journey

The local demo must support the following Navy JAG journey through real HTTP calls:

1. choose `Start Local Demo`;
2. list and open the seeded campaign;
3. inspect the role-safe campaign projection and available pack actions;
4. send a message through preparation, confirmation, commit, and authoritative reload;
5. start a scene, submit one player turn, receive deterministic server-produced NPC dialogue, and close the scene;
6. advance the authoritative clock and observe due-event catch-up;
7. inspect a dependency, prepare and confirm a valid cancellation where available;
8. inspect a role-safe document and perform a consequential document action only when the pack declares one; and
9. close and relaunch the demo, confirming that the original seed is restored.

The first demo does not implement file upload/download, import/export, owner backup/restore, developer diagnostics, durable credentials, durable campaign saves, or new gameplay behavior.

## 6. State and reset semantics

The server process owns all committed demo state. Godot may cache only the already-approved sanitized player projection and an uncommitted draft. The server writes no campaign, hidden state, token, prompt, or aggregate to disk.

Closing the Godot client through the launcher stops the server. Restarting the launcher constructs a new adapter and reseeds the campaign. A backend crash has the same reset effect after relaunch.

The persistence boundary must remain replaceable so a later reviewed phase can add encrypted local save files. This phase must not invent a save-file format, encryption scheme, migration policy, or recovery workflow.

## 7. Failure and recovery behavior

- **Port occupied:** stop before launch and identify port `8788`; do not select a silent fallback port.
- **Backend readiness timeout:** do not launch Godot; terminate the child backend and report the failure.
- **Backend disconnect:** Godot enters its existing disconnected/read-only state, preserves an uncommitted draft, and blocks commit.
- **Ambiguous mutation response:** preserve the original payload, action ID, expected version, and idempotency key; refresh and retry only according to the existing exact-replay rules.
- **Stale version:** refresh the authoritative projection and require renewed preparation and confirmation.
- **Malformed or unsafe DTO:** fail closed and do not cache the response.
- **Unsupported demo operation:** return the normal typed capability error; do not fall back to production infrastructure.
- **Client exit:** stop the backend and discard memory-only state.

Local logs must be concise and sanitized. They may contain timestamps, request IDs, method/path, status, and error codes, but not bearer tokens, hidden state, prompts, full campaign payloads, or complete document content.

## 8. Security boundaries

- Loopback binding is explicit and verified after startup.
- Demo identity injection exists only in the local server composition root.
- Production API routes continue to validate Cloudflare Access JWTs.
- Production Godot exports cannot enable demo authentication through configuration or an environment variable.
- No provider key, service token, client secret, trusted prompt, D1 identifier, R2 identifier, or live Sites project identifier is required.
- The demo server must have no production persistence or file-storage adapter in its dependency graph.
- The existing hidden-GM-state and player-projection boundaries remain enforced even though the demo has only one local user.

## 9. Verification strategy

### 9.1 TypeScript tests

- Start the real demo server on loopback with an isolated test port and exercise health, routing, method rejection, and clean shutdown. A constructor-level ephemeral-port option may exist only for tests; the shipped launcher remains fixed to `8788`.
- Complete the Navy JAG journey through HTTP, not direct service calls.
- Prove deterministic reseeding across two fresh server instances.
- Prove no external network adapter, D1 adapter, or R2 adapter is constructed.
- Cover duplicate submission, lost successful response, stale version, invalid payload, and deterministic AI fallback.
- Verify player responses and logs omit hidden state, tokens, prompts, and full authoritative aggregates.
- Smoke-test campaign bootstrap and compatible action discovery for every bundled Scenario Pack while keeping Navy JAG as the deep acceptance fixture.

### 9.2 Godot tests

- Verify `Start Local Demo` is available only with the `local_demo` feature.
- Verify ordinary production mode still enters the Cloudflare Access flow.
- Complete campaign open, action preparation, confirmation, commit, refresh, disconnect, and retry flows against shared contract fixtures.
- Verify malformed and unknown nested response fields fail closed or are removed by the approved DTO schema.
- Verify backend loss blocks commit while preserving only the allowed draft fields.

### 9.3 Build and CI gates

Retain all current locked install, lint, TypeScript test, typecheck, build, artifact, Godot import, native-test, deterministic Windows export, and immutable baseline-tag checks.

CI additionally builds the `local_demo` preset twice and compares its executable and pack bytes. It validates that the normal Windows export has no active demo entry path. CI does not upload either artifact and contains no deployment step, secret, or live-resource access.

Before the local handoff, run the full repository suite and a Windows smoke launch from the generated local bundle. Record commands, versions, hashes, and results in the PR description or review evidence.

## 10. Delivery sequence

1. Human-review PR #6 and squash-merge it with an exact-head guard.
2. Wait for the protected `main` workflow to pass on the merge SHA.
3. Create a new isolated local-demo branch from that exact `main`.
4. Add failing contract tests for server lifecycle, identity isolation, reset, and the Navy JAG HTTP journey.
5. Implement the local server composition root and deterministic fixture adapters.
6. Add failing Godot tests for feature-gated demo entry and production separation.
7. Implement the demo sign-in path without changing production OAuth behavior.
8. Add the demo export preset, launcher, ignored artifact location, and local instructions.
9. Run security, determinism, all-pack compatibility, and complete repository verification.
10. Open a draft PR with no deployment authorization, review the exact diff, and observe CI.
11. After human merge approval and green `main`, build and launch the unsigned local bundle on the owner's machine.
12. Collect owner feedback before separately planning encrypted local persistence.

## 11. Acceptance criteria

This phase is complete only when:

- a one-command or double-click Windows launch starts both local processes;
- the complete Navy JAG acceptance journey succeeds through the real `/api/v1` boundary;
- the backend listens only on loopback and performs no external network or live-resource access;
- production authentication and the normal Windows export contain no usable demo bypass;
- duplicate, ambiguous, stale, malformed, and disconnected cases fail or recover as designed;
- closing and relaunching restores the exact initial seed;
- two local-demo exports are deterministic;
- all existing CI gates and new demo gates pass;
- the generated bundle remains local, unsigned, unpublished, and undeployed; and
- Sites project `appgprj_6a7c97cf96148191a1b671006efe9e35`, Cloudflare Access, D1/R2, staging, and production remain unchanged.

Completion authorizes local owner testing only. It does not authorize persistent local saves, staging, deployment, production cutover, React retirement, or distribution.
