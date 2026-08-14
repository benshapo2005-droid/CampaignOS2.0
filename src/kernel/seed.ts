import type { ScenarioPack, ScenarioSeed } from "../scenario/types.ts";
import type { CampaignState } from "./types.ts";
import { addMinutes, fingerprint, makeId } from "./util.ts";

export type HydratedSeedContent = Pick<
  CampaignState,
  "records" | "knowledge" | "relationships" | "dependencies" | "scheduledEvents"
>;

const RICH_SEED_KEYS = [
  "messages",
  "tasks",
  "calendar",
  "people",
  "matters",
  "documents",
  "knowledge",
  "relationships",
  "dependencies",
  "scheduledConsequences",
  "sceneProfiles",
] as const;

export function hasRichScenarioSeed(seed: ScenarioSeed): boolean {
  return RICH_SEED_KEYS.some((key) => seed[key] !== undefined);
}

export function hydrateRichScenarioSeed(
  seed: ScenarioSeed,
  campaignId: string,
  startAt: string,
  campaignCreatedEventId: string,
): HydratedSeedContent {
  const ids = new Map<string, string>();
  const declare = (kind: string, key: string) => ids.set(key, makeId(kind, campaignId, key));
  seed.messages?.forEach((item) => declare("message", item.key));
  seed.tasks?.forEach((item) => declare("task", item.key));
  seed.calendar?.forEach((item) => declare("calendar", item.key));
  seed.people?.forEach((item) => declare("person", item.key));
  seed.matters?.forEach((item) => declare("matter", item.key));
  seed.documents?.forEach((item) => declare("document", item.key));
  seed.knowledge?.forEach((item) => declare("knowledge", item.key));
  seed.dependencies?.forEach((item) => declare("dependency", item.key));
  seed.scheduledConsequences?.forEach((item) => declare("scheduled", item.key));

  const resolve = (key: string) => {
    const resolved = ids.get(key);
    if (!resolved) throw new Error(`Unresolved validated seed reference: ${key}`);
    return resolved;
  };
  const at = (minutes: number) => {
    const timestamp = Date.parse(startAt) + minutes * 60_000;
    if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 8_640_000_000_000_000) {
      throw new Error(`Seed offset does not produce a valid timestamp: ${minutes}`);
    }
    return new Date(timestamp).toISOString();
  };

  const dependencies = (seed.dependencies ?? []).map((item) => ({
    id: resolve(item.key),
    type: item.type,
    title: item.title,
    requestedFrom: resolve(item.requestedFrom),
    createdAt: at(item.createdOffsetMinutes ?? 0),
    dueAt: item.dueOffsetMinutes == null ? null : at(item.dueOffsetMinutes),
    status: item.status ?? "pending",
    resolvedAt: item.resolvedOffsetMinutes == null ? null : at(item.resolvedOffsetMinutes),
    sourceEventId: campaignCreatedEventId,
  }));

  return {
    records: {
      messages: (seed.messages ?? []).map((item) => ({
        id: resolve(item.key),
        direction: item.direction,
        from: item.from,
        to: item.to,
        subject: item.subject,
        body: item.body,
        ts: at(item.tsOffsetMinutes ?? 0),
        immutable: item.immutable ?? true,
        status: item.status ?? item.direction,
      })),
      tasks: (seed.tasks ?? []).map((item) => ({
        id: resolve(item.key),
        title: item.title,
        owner: item.owner,
        source: resolve(item.source),
        dueAt: item.dueOffsetMinutes == null ? null : at(item.dueOffsetMinutes),
        status: item.status ?? "open",
        blocker: item.blocker == null ? null : resolve(item.blocker),
      })),
      calendar: (seed.calendar ?? []).map((item) => ({
        id: resolve(item.key),
        title: item.title,
        startAt: at(item.startOffsetMinutes),
        endAt: at(item.endOffsetMinutes),
        location: item.location,
        status: item.status ?? "scheduled",
      })),
      people: (seed.people ?? []).map((item) => ({
        id: resolve(item.key),
        name: item.name,
        role: item.role,
        organization: item.organization,
        lastInteractionAt: item.lastInteractionOffsetMinutes == null ? null : at(item.lastInteractionOffsetMinutes),
        relationshipEvidence: [...(item.relationshipEvidence ?? [])],
      })),
      matters: (seed.matters ?? []).map((item) => ({
        id: resolve(item.key),
        title: item.title,
        type: item.type,
        status: item.status ?? "active",
        summary: item.summary,
        linkedIds: (item.linkedRecords ?? []).map(resolve),
      })),
      documents: (seed.documents ?? []).map((item) => ({
        id: resolve(item.key),
        title: item.title,
        kind: item.kind,
        status: item.status ?? "final",
        version: item.version ?? 1,
        body: item.body,
        provenance: resolve(item.provenance),
        createdAt: at(item.createdOffsetMinutes ?? 0),
      })),
      interactions: [],
    },
    knowledge: (seed.knowledge ?? []).map((item) => ({
      id: resolve(item.key),
      classification: item.classification,
      statement: item.statement,
      provenance: resolve(item.provenance),
    })),
    relationships: Object.fromEntries(
      (seed.relationships ?? []).map((item) => [
        resolve(item.person),
        { evidence: [...item.evidence] },
      ]),
    ),
    dependencies,
    scheduledEvents: (seed.scheduledConsequences ?? []).map((item) => {
      const dependencyId = resolve(item.dependency);
      const dueAt = at(item.dueOffsetMinutes);
      const payload = {
        dependencyId,
        from: item.message.from,
        to: item.message.to,
        subject: item.message.subject,
        body: item.message.body,
      };
      return {
        id: resolve(item.key),
        dueAt,
        ruleId: item.ruleId,
        causeEventId: campaignCreatedEventId,
        status: "pending" as const,
        payload,
        fingerprint: fingerprint({ ruleId: item.ruleId, dependencyId, dueAt, message: item.message }),
      };
    }),
  };
}

export function hydrateFallbackScenarioSeed(input: {
  campaignId: string;
  pack: ScenarioPack;
  displayName: string;
  normalizedTs: string;
  organization: string;
  location: string;
  briefing?: string;
}): HydratedSeedContent {
  const supervisorId = makeId("person", input.campaignId, "supervisor");
  const counterpartId = makeId("person", input.campaignId, "counterpart");
  const briefingId = makeId("message", input.campaignId, "briefing");
  const taskId = makeId("task", input.campaignId, "initial-review");
  const calendarId = makeId("calendar", input.campaignId, "orientation");
  const matterId = makeId("matter", input.campaignId, "initial-workspace");
  const documentId = makeId("document", input.campaignId, "operating-brief");

  return {
    records: {
      messages: [
        {
          id: briefingId,
          direction: "received",
          from: "Supervisor",
          to: input.displayName,
          subject: "Initial operating brief",
          body:
            input.briefing ??
            `Review the current record, your authority, and the immediate schedule before taking action in ${input.pack.name}.`,
          ts: input.normalizedTs,
          immutable: true,
          status: "received",
        },
      ],
      tasks: [
        {
          id: taskId,
          title: "Review the initial operating brief",
          owner: input.displayName,
          source: briefingId,
          dueAt: addMinutes(input.normalizedTs, 180),
          status: "open",
          blocker: null,
        },
      ],
      calendar: [
        {
          id: calendarId,
          title: "Role orientation",
          startAt: addMinutes(input.normalizedTs, 60),
          endAt: addMinutes(input.normalizedTs, 90),
          location: input.location,
          status: "scheduled",
        },
      ],
      people: [
        {
          id: supervisorId,
          name: "Supervisor",
          role: "Direct supervisor",
          organization: input.organization,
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
          createdAt: input.normalizedTs,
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
  };
}
