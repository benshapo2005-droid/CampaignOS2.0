import type {
  CampaignState,
  CommitRequest,
  DependencyRecord,
  ScheduledEvent,
} from "../kernel/types.ts";
import { makeId, requireText } from "../kernel/util.ts";
import type { DomainMutationResult } from "./types.ts";

const DEPENDENCY_TYPES: DependencyRecord["type"][] = [
  "information_request",
  "delegated_work",
  "review",
  "approval",
  "rsvp",
  "callback",
  "external_decision",
];

export class DependencyService {
  create(
    campaign: CampaignState,
    request: CommitRequest,
    sourceEventId: string,
  ): DomainMutationResult {
    const type = requireDependencyType(request.payload.type);
    const title = requireText(request.payload.title, "title");
    const requestedFrom = requireText(request.payload.requestedFrom, "requestedFrom");
    const dueAt = optionalTimestamp(request.payload.dueAt, "dueAt");
    const dependencyId = makeId("dependency", campaign.campaignId, request.idempotencyKey);
    const dependency: DependencyRecord = {
      id: dependencyId,
      type,
      title,
      requestedFrom,
      createdAt: campaign.clock.ts,
      dueAt,
      status: "pending",
      resolvedAt: null,
      sourceEventId,
    };
    campaign.dependencies.push(dependency);

    const scheduled = dueAt
      ? [scheduledDependencyEvaluation(dependency, sourceEventId)]
      : [];
    return {
      affectedIds: [dependencyId, ...scheduled.map((event) => event.id)],
      createdIds: [dependencyId, ...scheduled.map((event) => event.id)],
      publicEventPayload: { type, title, requestedFrom, dueAt },
      scheduledConsequences: scheduled,
    };
  }

  cancel(campaign: CampaignState, request: CommitRequest): DomainMutationResult {
    const dependency = requirePendingDependency(campaign, request.payload.dependencyId);
    dependency.status = "cancelled";
    const scheduledIds: string[] = [];
    for (const event of campaign.scheduledEvents) {
      if (event.status !== "pending" || event.payload.dependencyId !== dependency.id) continue;
      event.status = "cancelled";
      scheduledIds.push(event.id);
    }
    return {
      affectedIds: [dependency.id, ...scheduledIds],
      createdIds: [],
      publicEventPayload: { dependencyId: dependency.id, status: dependency.status },
      scheduledConsequences: [],
    };
  }

  resolve(
    campaign: CampaignState,
    dependencyId: string,
    resolution: Record<string, unknown>,
    authority: { trusted: boolean },
  ): DomainMutationResult {
    if (!authority.trusted) throw new Error("Only a trusted world resolver may resolve an external dependency");
    const dependency = requirePendingDependency(campaign, dependencyId);
    dependency.status = "resolved";
    dependency.resolvedAt = campaign.clock.ts;
    return {
      affectedIds: [dependency.id],
      createdIds: [],
      publicEventPayload: { dependencyId, status: dependency.status, resolution },
      scheduledConsequences: [],
    };
  }
}

function requireDependencyType(value: unknown): DependencyRecord["type"] {
  const type = requireText(value, "type") as DependencyRecord["type"];
  if (!DEPENDENCY_TYPES.includes(type)) throw new Error("type is not a recognized dependency type");
  return type;
}

function requirePendingDependency(campaign: CampaignState, value: unknown) {
  const dependencyId = requireText(value, "dependencyId");
  const dependency = campaign.dependencies.find((candidate) => candidate.id === dependencyId);
  if (!dependency) throw new Error("Dependency not found");
  if (dependency.status !== "pending") throw new Error("Only a pending dependency can change");
  return dependency;
}

function optionalTimestamp(value: unknown, field: string) {
  if (value === undefined || value === null || value === "") return null;
  const text = requireText(value, field);
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) throw new Error(`${field} must be a valid timestamp`);
  return date.toISOString();
}

function scheduledDependencyEvaluation(
  dependency: DependencyRecord,
  sourceEventId: string,
): ScheduledEvent {
  return {
    id: makeId("scheduled", dependency.id, "evaluation"),
    dueAt: dependency.dueAt!,
    ruleId: "generic.dependency_due",
    causeEventId: sourceEventId,
    status: "pending",
    payload: { dependencyId: dependency.id, dependencyType: dependency.type },
    fingerprint: `generic.dependency_due:${dependency.id}`,
  };
}
