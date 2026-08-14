import type { ScenarioPack } from "../scenario/types.ts";
import { validateScenarioPack } from "../scenario/registry.ts";
import {
  hasRichScenarioSeed,
  hydrateFallbackScenarioSeed,
  hydrateRichScenarioSeed,
} from "./seed.ts";
import type { CampaignSettings, CampaignState } from "./types.ts";
import { ENGINE_SCHEMA_VERSION } from "./types.ts";
import { makeId } from "./util.ts";

export type CreateCampaignInput = {
  campaignId: string;
  pack: ScenarioPack;
  roleId: string;
  identity: { displayName: string; pronouns?: string };
  startAt?: string;
  title?: string;
  settings?: Partial<CampaignSettings>;
  initialConditions?: { location?: string; briefing?: string };
};

export function createCampaign(input: CreateCampaignInput): CampaignState {
  const failures = validateScenarioPack(input.pack);
  if (failures.length) throw new Error(`Invalid Scenario Pack: ${failures.join("; ")}`);
  const role = input.pack.roles.find((candidate) => candidate.id === input.roleId);
  if (!role) throw new Error(`Role ${input.roleId} is not defined by ${input.pack.name}`);

  const ts = input.startAt ?? input.pack.seed.clock?.ts ?? new Date().toISOString();
  const normalizedTs = new Date(ts).toISOString();
  const organization = role.organization ?? input.pack.name;
  const richSeed = hasRichScenarioSeed(input.pack.seed);
  const location = richSeed
    ? input.pack.seed.clock?.location ?? "Primary workplace"
    : input.initialConditions?.location ?? input.pack.seed.clock?.location ?? "Primary workplace";
  const initialEventId = makeId("evt", input.campaignId, "created");

  const settings: CampaignSettings = {
    realism: input.settings?.realism ?? "strict",
    directorMode: input.settings?.directorMode ?? "active",
    worldAutonomy: input.settings?.worldAutonomy ?? "contextual",
    timeGranularity: input.settings?.timeGranularity ?? "workday",
  };
  const seedContent = richSeed
    ? hydrateRichScenarioSeed(input.pack.seed, input.campaignId, normalizedTs, initialEventId)
    : hydrateFallbackScenarioSeed({
        campaignId: input.campaignId,
        pack: input.pack,
        displayName: input.identity.displayName,
        normalizedTs,
        organization,
        location,
        briefing: input.initialConditions?.briefing,
      });

  return {
    engineSchemaVersion: ENGINE_SCHEMA_VERSION,
    campaignId: input.campaignId,
    ...(richSeed ? { seedIdScope: input.campaignId } : {}),
    title: input.title ?? `${input.pack.name}: ${input.identity.displayName}`,
    scenarioPackId: input.pack.id,
    scenarioPackVersion: input.pack.version,
    stateVersion: 0,
    clock: {
      ts: normalizedTs,
      timezone: input.pack.seed.clock?.timezone ?? "Scenario local time",
      location,
      mode: settings.timeGranularity.toUpperCase() as CampaignState["clock"]["mode"],
      lastEvaluationAt: normalizedTs,
    },
    player: {
      displayName: input.identity.displayName.trim() || "Player",
      pronouns: input.identity.pronouns?.trim() || "unspecified",
      roleId: role.id,
      roleTitle: role.title,
      organization,
    },
    navigation: structuredClone(input.pack.modules),
    records: seedContent.records,
    knowledge: seedContent.knowledge,
    relationships: seedContent.relationships,
    dependencies: seedContent.dependencies,
    scheduledEvents: seedContent.scheduledEvents,
    eventLog: [
      {
        id: initialEventId,
        ts: normalizedTs,
        type: "campaign.created",
        actor: input.identity.displayName,
        source: "new_simulation_wizard",
        affectedIds: [input.campaignId],
        payload: { scenarioPackId: input.pack.id, roleId: role.id },
        visibility: "player",
        causationId: null,
        correlationId: initialEventId,
        stateVersionBefore: 0,
        stateVersionAfter: 0,
      },
    ],
    actionReceipts: [],
    activeScene: null,
    settings,
    migrations: [],
    validationFailures: [],
  };
}
