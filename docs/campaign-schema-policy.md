# Campaign Schema and Migration Policy

Simulation OS stores one authoritative campaign aggregate in D1. Every saved aggregate carries `engineSchemaVersion`, `scenarioPackId`, `scenarioPackVersion`, `stateVersion`, and `migrations`.

## Version responsibilities

`engineSchemaVersion` changes only when the persisted `CampaignState` shape or meaning changes in a way that an older snapshot cannot safely satisfy without transformation. Adding a player projection field, changing a UI component, adding an unpersisted application command, or changing a D1 index does not increment it.

`scenarioPackVersion` changes when pack data, rules, actions, modules, roles, or seed behavior change. If an existing campaign bound to an older pack needs state transformation, add a Scenario Pack migration keyed by pack ID and source version.

Installed pack versions are addressed by exact ID and version. The registry rejects duplicate identities and accepts configuration only when every installed pack ID has one installed explicit default and no unknown default IDs are present. Creation alone may omit a version, in which case the service uses this validated registry metadata. Campaign open, import, projection, and execution must use the stored exact version and fail closed when it is unavailable; they never infer a replacement from install order or semantic-version precedence. Navy JAG Career `0.1.0` remains the creation default for this foundation PR. The later Navy JAG `0.2` content PR may change that default only after acceptance and with its own compatibility evidence.

`stateVersion` increments once per successful authoritative transition. It is an optimistic-concurrency token, not a schema version.

## Three separate migration paths

1. A campaign migration transforms an old authoritative campaign snapshot from one `engineSchemaVersion` to the next.
2. A Scenario Pack migration transforms pack-bound campaign state when the pack contract changes.
3. A D1 migration changes relational tables, columns, indexes, or constraints through checked-in Drizzle SQL.

These paths may ship together, but they remain independently declared and tested.

## Campaign migration procedure

1. Add a deterministic migration to `src/migrations/registry.ts` with one source version and one target version.
2. Increment `ENGINE_SCHEMA_VERSION` only after the migration exists.
3. Validate the input snapshot enough to identify its version and required legacy fields.
4. Apply migrations in order without network calls, model calls, current-time reads, or random values.
5. Append one `MigrationRecord` for each applied step.
6. Deep-validate the completed campaign before it may be opened, imported, or persisted.
7. Reject future schema versions. Never guess how to downgrade them.
8. Add a checked-in fixture for the old version and prove that import, migration, export, and re-import are stable.

The current release keeps `engineSchemaVersion` at 1 because its projection, rule, service, and UI changes do not alter the persisted campaign shape.

## Import and failure policy

Imports parse JSON, reject unsupported future versions, apply registered deterministic migrations, verify that the referenced exact Scenario Pack ID and version exists, and run the full campaign validator. A failure returns path-aware issues and never partially saves a campaign. Hidden GM state is never imported from or exported to the ordinary campaign file. Adding another installed pack version does not itself migrate or mutate an existing campaign.

## D1 deployment policy

Drizzle SQL is the sole D1 migration authority. Runtime request handlers must not issue `CREATE`, `ALTER`, `DROP`, or repair DDL. The persistence adapter may run read-only health checks and return a stable storage-unavailable error until deployment migrations are healthy.
