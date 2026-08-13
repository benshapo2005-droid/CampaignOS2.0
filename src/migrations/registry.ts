import type { CampaignState, MigrationRecord } from "../kernel/types.ts";

export type CampaignMigration = {
  id: string;
  fromVersion: number;
  toVersion: number;
  transform: (state: Record<string, unknown>) => Record<string, unknown>;
};

export const migrationRegistry: CampaignMigration[] = [];

export function migrateCampaign(input: Record<string, unknown>, targetVersion: number): CampaignState {
  let current = structuredClone(input);
  let version = Number(current.engineSchemaVersion ?? 0);
  if (version > targetVersion) {
    throw new Error(`Campaign schema ${version} is newer than supported schema ${targetVersion}`);
  }

  while (version < targetVersion) {
    const migration = migrationRegistry.find((candidate) => candidate.fromVersion === version);
    if (!migration) throw new Error(`No migration registered from engine schema ${version}`);
    current = migration.transform(current);
    const history = Array.isArray(current.migrations) ? (current.migrations as MigrationRecord[]) : [];
    history.push({
      id: migration.id,
      fromVersion: migration.fromVersion,
      toVersion: migration.toVersion,
      appliedAt: new Date().toISOString(),
    });
    current.migrations = history;
    current.engineSchemaVersion = migration.toVersion;
    version = migration.toVersion;
  }
  return current as unknown as CampaignState;
}
