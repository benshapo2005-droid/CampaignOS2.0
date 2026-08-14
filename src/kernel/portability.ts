import { migrateCampaign } from "../migrations/registry.ts";
import type { ScenarioPack } from "../scenario/types.ts";
import { ENGINE_SCHEMA_VERSION, type CampaignState } from "./types.ts";
import { assertValidCampaign } from "../schemas/campaign.ts";
import { hasRichScenarioSeed } from "./seed.ts";

type ExportBundle = {
  format: "simulation-os-campaign";
  formatVersion: 1;
  exportedAt: string;
  campaign: CampaignState;
};

export function exportCampaign(campaign: CampaignState): string {
  const bundle: ExportBundle = {
    format: "simulation-os-campaign",
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    campaign: structuredClone(campaign),
  };
  return JSON.stringify(bundle, null, 2);
}

export function importCampaign(
  serialized: string,
  options: { campaignId: string; availablePacks: ScenarioPack[] },
): CampaignState {
  const parsed = JSON.parse(serialized) as Partial<ExportBundle> | CampaignState;
  const raw =
    "format" in parsed && parsed.format === "simulation-os-campaign"
      ? parsed.campaign
      : (parsed as CampaignState);
  if (!raw || typeof raw !== "object") throw new Error("Campaign import is not a JSON object");
  const migrated = assertValidCampaign(
    migrateCampaign(raw as unknown as Record<string, unknown>, ENGINE_SCHEMA_VERSION),
  );
  const pack = options.availablePacks.find(
    (candidate) =>
      candidate.id === migrated.scenarioPackId && candidate.version === migrated.scenarioPackVersion,
  );
  if (!pack) {
    throw new Error(
      `Campaign requires Scenario Pack version that is not installed: ${migrated.scenarioPackId}@${migrated.scenarioPackVersion}`,
    );
  }
  if (migrated.seedIdScope === undefined && hasRichScenarioSeed(pack.seed)) {
    migrated.seedIdScope = migrated.campaignId;
  }
  migrated.campaignId = options.campaignId;
  return migrated;
}
