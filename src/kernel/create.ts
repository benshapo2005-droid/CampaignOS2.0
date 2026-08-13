import type { ScenarioPack } from "../scenario/types.ts";
import { validateScenarioPack } from "../scenario/registry.ts";
import type { CampaignSettings, CampaignState } from "./types.ts";
import { ENGINE_SCHEMA_VERSION } from "./types.ts";
import { addMinutes, makeId } from "./util.ts";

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
  const location = input.initialConditions?.location ?? input.pack.seed.clock?.location ?? "Primary workplace";
  const supervisorId = makeId("person", input.campaignId, "supervisor");
  const counterpartId = makeId("person", input.campaignId, "counterpart");
  const briefingId = makeId("message", input.campaignId, "briefing");
  const taskId = makeId("task", input.campaignId, "initial-review");
  const calendarId = makeId("calendar", input.campaignId, "orientation");
  const matterId = makeId("matter", input.campaignId, "initial-workspace");
  const documentId = makeId("document", input.campaignId, "operating-brief");
  const initialEventId = makeId("evt", input.campaignId, "created");

  const settings: CampaignSettings = {
    realism: input.settings?.realism ?? "strict",
    directorMode: input.settings?.directorMode ?? "active",
    worldAutonomy: input.settings?.worldAutonomy ?? "contextual",
    timeGranularity: input.settings?.timeGranularity ?? "workday",
  };

  return {
    engineSchemaVersion: ENGINE_SCHEMA_VERSION,
    campaignId: input.campaignId,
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
    records: {
      messages: [
        {
          id: briefingId,
          direction: "received",
          from: "Supervisor",
          to: input.identity.displayName,
          subject: "Initial operating brief",
          body:
            input.initialConditions?.briefing ??
            `Review the current record, your authority, and the immediate schedule before taking action in ${input.pack.name}.`,
          ts: normalizedTs,
          immutable: true,
          status: "received",
        },
      ],
      tasks: [
        {
          id: taskId,
          title: "Review the initial operating brief",
          owner: input.identity.displayName,
          source: briefingId,
          dueAt: addMinutes(normalizedTs, 180),
          status: "open",
          blocker: null,
        },
      ],
      calendar: [
        {
          id: calendarId,
          title: "Role orientation",
          startAt: addMinutes(normalizedTs, 60),
          endAt: addMinutes(normalizedTs, 90),
          location,
          status: "scheduled",
        },
      ],
      people: [
        {
          id: supervisorId,
          name: "Supervisor",
          role: "Direct supervisor",
          organization,
          lastInteractionAt: null,
          relationshipEvidence: ["No direct interaction recorded yet."],
        },
        {
          id: counterpartId,
          name: "Primary counterpart",
          role: "External counterpart",
          organization: "External organization",
          lastInteractionAt: null,
          relationshipEvidence: ["Known through the initial operating record."],
        },
      ],
      matters: [
        {
          id: matterId,
          title: "Initial workspace",
          type: input.pack.family,
          status: "active",
          summary: "The first active body of work supplied by the Scenario Pack seed state.",
          linkedIds: [briefingId, taskId, calendarId, supervisorId],
        },
      ],
      documents: [
        {
          id: documentId,
          title: "Operating brief",
          kind: "reference",
          status: "final",
          version: 1,
          body: "Authority, current context, known commitments, and open work are maintained as structured records.",
          provenance: "Scenario Pack seed",
          createdAt: normalizedTs,
        },
      ],
      interactions: [],
    },
    knowledge: [
      {
        id: makeId("knowledge", input.campaignId, "initial"),
        classification: "REPORTED",
        statement: "The initial operating brief reflects the information currently available to the player.",
        provenance: briefingId,
      },
    ],
    relationships: {
      [supervisorId]: { evidence: ["No direct interaction recorded yet."] },
      [counterpartId]: { evidence: ["Known through the initial operating record."] },
    },
    dependencies: [],
    scheduledEvents: [],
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
