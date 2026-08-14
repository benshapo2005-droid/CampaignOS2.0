import type { CampaignState } from "../kernel/types.ts";
import { evaluateObjectiveProgress } from "../kernel/objectives.ts";
import type { ScenarioPack } from "../scenario/types.ts";
import type { PlayerCampaignProjection } from "./types.ts";

export function timelineProjection(campaign: CampaignState) {
  return campaign.eventLog
    .filter((event) => event.visibility === "player")
    .toSorted((a, b) => b.ts.localeCompare(a.ts))
    .map((event) => structuredClone(event));
}

export function projectForPlayer(campaign: CampaignState, pack: ScenarioPack): PlayerCampaignProjection {
  return {
    engineSchemaVersion: campaign.engineSchemaVersion,
    campaignId: campaign.campaignId,
    title: campaign.title,
    scenarioPackId: campaign.scenarioPackId,
    scenarioPackVersion: campaign.scenarioPackVersion,
    stateVersion: campaign.stateVersion,
    clock: structuredClone(campaign.clock),
    player: structuredClone(campaign.player),
    navigation: structuredClone(campaign.navigation),
    records: structuredClone(campaign.records),
    knowledge: campaign.knowledge
      .filter((item) => item.classification !== "RESTRICTED")
      .map((item) => structuredClone(item)),
    relationships: structuredClone(campaign.relationships),
    activeScene: structuredClone(campaign.activeScene),
    settings: structuredClone(campaign.settings),
    progress: evaluateObjectiveProgress(campaign, pack),
    timeline: timelineProjection(campaign),
    dependencySummaries: campaign.dependencies.map(
      ({ id, type, title, requestedFrom, createdAt, dueAt, status, resolvedAt }) => ({
        id,
        type,
        title,
        requestedFrom,
        createdAt,
        dueAt,
        status,
        resolvedAt,
      }),
    ),
  };
}
