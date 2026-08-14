# Authoritative API v1

## Status and boundary

`/api/v1` is the native-client boundary for the Godot migration. The backend remains authoritative for identity, authorization, domain rules, committed state, concurrency, idempotency, clocks, AI context, D1, and R2. The client receives only player-safe projections unless it explicitly requests an owner backup.

This repository change does not configure Cloudflare Access, deploy the API, create bindings, or access live D1/R2 data. Those actions require separate authorization.

## Authentication

Cloudflare Access Managed OAuth is the planned system-browser Authorization Code + PKCE flow. The Godot client presents its OAuth token to the Access-protected hostname. At the origin, API v1 accepts the `Cf-Access-Jwt-Assertion` added by Access and verifies:

- RS256 signature against the configured team JWKS, selected by `kid`;
- exact issuer (`ACCESS_TEAM_DOMAIN`);
- application audience (`ACCESS_AUDIENCE`);
- application-token type, expiry, and optional not-before time;
- a signed user email, from which server-side identity evidence is derived.

Unsigned identity headers and browser-supplied identity values are not used by API v1. JWKS values are cached for five minutes and refreshed once when a signing key is not found, supporting Access key rotation.

## Response contract

JSON success responses use:

```json
{
  "apiVersion": "1",
  "requestId": "server-generated-id",
  "data": {}
}
```

JSON failures use:

```json
{
  "apiVersion": "1",
  "requestId": "server-generated-id",
  "error": {
    "code": "STABLE_MACHINE_CODE",
    "message": "Human-readable summary"
  }
}
```

Validation issues and the latest authoritative version are included on applicable typed errors. File downloads are binary responses and carry `X-Simulation-Api-Version` and `X-Request-Id` headers instead of a JSON envelope.

## Simulation operations

`GET /api/v1/simulation` lists campaigns and capabilities. With `campaignId`, it returns a role-safe `PlayerCampaignProjection`. Native API v1 does not expose developer diagnostics or Director AI; both require a future server-derived GM capability and a separately reviewed safe output contract.

`POST /api/v1/simulation` accepts the existing runtime-validated operations plus:

- `prepare`: resolves the action definition on the server and returns the authoritative state version and commit action ID;
- `export`: returns only a player-safe projection;
- `ownerBackup`: returns the full owner-authorized portability bundle and must be treated as sensitive owner data;
- `ai`: accepts `selectedRecordId`, `participant`, and `purpose` only. The server resolves record content from player-visible authoritative state. Browser-supplied record objects are rejected.

Consequential commits and clock advances carry `campaignId`, `expectedVersion`, and `idempotencyKey`. Exact retries replay their receipt; new work based on a stale version fails with `STATE_CONFLICT` and requires refresh and renewed confirmation. Campaign operations that resolve a scenario pack require the exact stored pack ID and version.

Native pack catalogs expose safe metadata and action descriptors only. Each catalog item includes the server-validated Boolean `isDefault`; the full version catalog remains available for exact campaign reopen, while native creation candidates include only entries where `isDefault` is true. Player campaign responses expose server-derived objective progress summaries, but omit objective predicates and dependency edges, rich seed keys, scheduled events and payloads, receipts, restricted knowledge, and future scene-profile responses. A scene-profile line may cross this boundary only after the server commits it as ordinary player-visible transcript dialogue.

Owner-backup encryption and restore remain a later parity slice. The ordinary `export` operation is safe by default; full-state serialization is isolated behind the explicit `ownerBackup` operation.

## File operations

`/api/v1/files` supports authorized list, upload, download, and delete operations. Deletion first records `deleting` in authoritative metadata, then removes R2 bytes, then records `deleted`. If the final metadata transition is interrupted, the `deleting` record remains discoverable and the same delete request can safely retry.

## Behavioral verification

Contract tests cover stable envelopes, request IDs, role-safe export, explicit owner backup, strict AI context, Access JWT failure modes, stale-version rejection, exact idempotent replay, exact pack-version lookup, binary file headers, and retry recovery after an interrupted R2 deletion.
