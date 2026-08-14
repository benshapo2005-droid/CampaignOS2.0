import type { CampaignState, ScheduledEvent } from "./types.ts";
import { resolveScheduledRule, type ScheduledRuleExecutor } from "./scheduled-rules.ts";
import { makeId } from "./util.ts";

export function processDueScheduledEvents(
  campaign: CampaignState,
  stateVersionBefore: number,
  stateVersionAfter: number,
) {
  const createdIds: string[] = [];
  const due = campaign.scheduledEvents
    .filter((scheduled) =>
      scheduled.status === "pending" &&
      scheduled.dueAt <= campaign.clock.ts &&
      resolveScheduledRule(scheduled.ruleId) !== null,
    )
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id));

  for (const scheduled of due) {
    scheduled.status = "processed";
    const executor = resolveScheduledRule(scheduled.ruleId);
    if (executor) createdIds.push(...executeScheduledRule(executor, campaign, scheduled, stateVersionBefore, stateVersionAfter));
  }

  return createdIds;
}

function executeScheduledRule(
  executor: ScheduledRuleExecutor,
  campaign: CampaignState,
  scheduled: ScheduledEvent,
  stateVersionBefore: number,
  stateVersionAfter: number,
): string[] {
  if (executor === "scenario_dependency_response") {
    return executeScenarioDependencyResponse(campaign, scheduled, stateVersionBefore, stateVersionAfter);
  }
  return executeGenericDependencyResolution(campaign, scheduled, stateVersionBefore, stateVersionAfter);
}

function executeScenarioDependencyResponse(
  campaign: CampaignState,
  scheduled: ScheduledEvent,
  stateVersionBefore: number,
  stateVersionAfter: number,
): string[] {
  const payload = authoritativeDependencyResponse(scheduled.payload);
  if (!payload) return [];
  const dependency = campaign.dependencies.find((candidate) => candidate.id === payload.dependencyId);
  if (!dependency || dependency.status !== "pending") return [];

  dependency.status = "resolved";
  dependency.resolvedAt = campaign.clock.ts;
  return commitDependencyResolution(campaign, scheduled, stateVersionBefore, stateVersionAfter, {
    dependencyId: dependency.id,
    actor: payload.from,
    from: payload.from,
    to: payload.to,
    subject: payload.subject,
    body: payload.body,
  });
}

function executeGenericDependencyResolution(
  campaign: CampaignState,
  scheduled: ScheduledEvent,
  stateVersionBefore: number,
  stateVersionAfter: number,
): string[] {
  const dependencyId = String(scheduled.payload.dependencyId ?? "");
  const dependency = campaign.dependencies.find((candidate) => candidate.id === dependencyId);
  if (dependency) {
    dependency.status = "resolved";
    dependency.resolvedAt = campaign.clock.ts;
  }
  return commitDependencyResolution(campaign, scheduled, stateVersionBefore, stateVersionAfter, {
    dependencyId: dependency?.id ?? null,
    actor: dependency?.requestedFrom ?? "External actor",
    from: dependency?.requestedFrom ?? "External actor",
    to: campaign.player.displayName,
    subject: `Response: ${String(scheduled.payload.subject ?? scheduled.payload.title ?? "Pending item")}`,
    body: "The requested external response has arrived. Review the record before taking further action.",
  });
}

function commitDependencyResolution(
  campaign: CampaignState,
  scheduled: ScheduledEvent,
  stateVersionBefore: number,
  stateVersionAfter: number,
  response: {
    dependencyId: string | null;
    actor: string;
    from: string;
    to: string;
    subject: string;
    body: string;
  },
): string[] {
  const recordId = makeId("message", scheduled.id, "resolution");
  campaign.records.messages.push({
    id: recordId,
    direction: "received",
    from: response.from,
    to: response.to,
    subject: response.subject,
    body: response.body,
    ts: campaign.clock.ts,
    immutable: true,
    status: "received",
  });
  const resolutionEventId = makeId("evt", scheduled.id, "resolved");
  campaign.eventLog.push({
    id: resolutionEventId,
    ts: campaign.clock.ts,
    type: "dependency.resolved",
    actor: response.actor,
    source: scheduled.ruleId,
    affectedIds: [recordId, ...(response.dependencyId ? [response.dependencyId] : [])],
    payload: { scheduledEventId: scheduled.id, dependencyId: response.dependencyId },
    visibility: "player",
    causationId: scheduled.causeEventId,
    correlationId: scheduled.causeEventId,
    stateVersionBefore,
    stateVersionAfter,
  });
  return [recordId, resolutionEventId];
}

function authoritativeDependencyResponse(payload: Record<string, unknown>) {
  const keys = ["dependencyId", "from", "to", "subject", "body"] as const;
  if (!keys.every((key) => typeof payload[key] === "string" && payload[key].trim())) return null;
  return Object.fromEntries(keys.map((key) => [key, payload[key]])) as Record<(typeof keys)[number], string>;
}
