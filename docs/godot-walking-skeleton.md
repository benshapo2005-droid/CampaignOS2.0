# Godot walking skeleton

Simulation OS now has a Windows-first Godot 4.7.1 client skeleton under `clients/godot`. This is a migration client, not a second authority: identity, authorization, domain rules, state, concurrency, idempotency, clocks, AI, D1, and R2 remain exclusively on the TypeScript backend.

## Navy JAG loop

The native flow signs in through the system browser, lists campaigns, opens a role-safe Navy JAG projection, prepares a message action, requires explicit confirmation, commits with the current campaign version and a unique idempotency key, and reloads the authoritative result returned by the service. `STATE_CONFLICT` stores only the uncommitted draft, refreshes the projection, and requires preparation and confirmation again.

The client decoder rejects malformed envelopes and known authoritative or GM-only campaign fields. The initial local cache is limited to the sanitized player projection and an uncommitted subject/body draft. A disconnect blocks commits until a successful campaign refresh. Tokens remain in process memory and are cleared when the client exits.

## Authentication configuration

Cloudflare Access Managed OAuth uses RFC 9728 resource discovery, RFC 8414 authorization-server metadata, dynamic public-client registration, Authorization Code with S256 PKCE, the RFC 8707 resource parameter, and a loopback callback. The desktop process reads one non-secret setting at runtime:

- `SIMULATION_OS_API_BASE_URL`

The Access application must allow loopback clients. Client registration, OAuth endpoints, and tokens are discovered or held only in process memory. If an access token expires, the client preserves an uncommitted draft, returns to system-browser sign-in, and refreshes authoritative campaign state before it can commit.

No service token, provider key, client secret, trusted prompt, or live resource identifier belongs in the Godot project. Access configuration and any backend deployment require separate authorization.

## Accessibility and migration limits

The scenes use Godot 2D `Control` nodes, scalable text, explicit labels, keyboard focus, and no motion effects. HTTPS/JSON is the only client transport. The React client remains frozen and present until the recorded parity matrix and complete compatibility gates authorize a dedicated retirement PR.

This gate adds no deployment workflow and does not access Sites, D1, R2, staging, or production.
