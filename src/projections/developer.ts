import type { CampaignState } from "../kernel/types.ts";
import { validateScenarioPack } from "../scenario/registry.ts";
import type { ScenarioPack } from "../scenario/types.ts";
import type { CapabilityReport, DeveloperSnapshot, HiddenStateBoundaryReport } from "./types.ts";

export function projectForDeveloper(
  campaign: CampaignState,
  pack: ScenarioPack,
  capabilities: CapabilityReport,
  hiddenStateBoundary: HiddenStateBoundaryReport,
): DeveloperSnapshot {
  return {
    engineSchemaVersion: campaign.engineSchemaVersion,
    scenarioPackId: campaign.scenarioPackId,
    scenarioPackVersion: campaign.scenarioPackVersion,
    stateVersion: campaign.stateVersion,
    eventLog: structuredClone(campaign.eventLog),
    scheduledEvents: structuredClone(campaign.scheduledEvents),
    dependencies: structuredClone(campaign.dependencies),
    actionReceipts: structuredClone(campaign.actionReceipts),
    migrations: structuredClone(campaign.migrations),
    validationFailures: structuredClone(campaign.validationFailures),
    scenarioValidationFailures: validateScenarioPack(pack),
    capabilities: structuredClone(capabilities),
    hiddenStateBoundary: structuredClone(hiddenStateBoundary),
  };
}
