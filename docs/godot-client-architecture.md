# Godot Client and Authoritative Backend Decision

Status: accepted on 2026-08-13

## Product boundary

Simulation OS will use a Windows-first Godot client as its only long-term
player and GM interface. The existing React/Vinext interface is frozen as a
behavioral reference during migration and will be removed only after recorded
Godot parity. The Cloudflare-hosted TypeScript service remains the authoritative
HTTPS backend; replacing the browser client does not move trusted simulation
logic into Godot.

The client is pinned in `clients/godot/.godot-version` to Godot 4.7.1 Standard.
The initial implementation uses typed GDScript, 2D `Control` scenes, and a
Windows export target.

## Authority and data flow

The backend exclusively owns identity, authorization, domain rules, committed
campaign state, optimistic concurrency, idempotency, clocks, AI orchestration,
D1 persistence, and R2 file bytes. Godot owns presentation, navigation,
transient form state, sanitized read-only cache data, and uncommitted drafts.

The native client will use a versioned HTTPS/JSON API. It receives role-safe
projections and submits typed commands containing identifiers, an expected
state version, and an idempotency key. It must not receive or reconstruct the
authoritative campaign aggregate. WebSockets require a later approved need for
server push.

Cloudflare Access Managed OAuth with Authorization Code and PKCE is the planned
owner sign-in boundary. The client opens the system browser and keeps tokens in
memory for the first release. Service tokens, OpenAI keys, backend credentials,
and trusted prompts must never be embedded in the executable.

When offline, Godot may display only a previously sanitized player projection
and local drafts. It must refresh authoritative state and require renewed
confirmation before committing after reconnection. Hidden GM state, developer
snapshots, AI context, and credentials are never persisted in the client cache.

Scenario Pack catalogs expose only safe identity/default metadata, navigation,
and action descriptors. Rich seed collections, seed keys, objective predicates
and dependency edges, scheduled events and payloads, action receipts,
restricted knowledge, and deterministic scene profiles remain server-only.
Godot caches only the derived objective progress summary and ordinary committed
player-visible state. Its strict decoder rejects unknown authoritative fields
and `RESTRICTED` knowledge even if a malformed response attempts to include
them.

The native bootstrap retains every installed pack version so an existing
campaign can reopen against its exact ID and version. Each decoded pack requires
a Boolean `isDefault`; creation candidates are a separate default-only view and
do not send a client-selected version to the create contract.

## Migration and baseline governance

Development proceeds through narrow, reviewed vertical slices: versioned API,
Navy JAG walking skeleton, feature parity, native AI, owner beta, and finally
React retirement. Snapshots remain authoritative through beta; this decision
does not authorize an event-sourced cutover.

The annotated tag `baseline/sites-v3-d4770f0` remains the immutable proof of the
verified Sites import. It must continue to peel to commit
`9f50bb68ae37ad0117022b844792b7bc121c9eb7`, whose 148 source paths match the
manifest SHA-256
`63c2803e403783668ca038bb05eaa71281d6d4414d43438c057783cc9925e033`.
Evolving `main` is allowed to change imported files; CI verifies the protected
baseline tag rather than requiring historical blob IDs at `HEAD`.

## Explicit exclusions

This decision adds no deployment workflow and authorizes no Sites, D1, R2,
staging, production, signing, distribution, mobile, 3D, multiplayer, or
WebSocket work. In particular, the recorded live Sites project
`appgprj_6a7c97cf96148191a1b671006efe9e35` is never a migration or deployment
target.
