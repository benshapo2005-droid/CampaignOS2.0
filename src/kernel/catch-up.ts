import type { CampaignState } from "./types.ts";
import { isScheduledRuleExecutable } from "./scheduled-rules.ts";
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
      isScheduledRuleExecutable(scheduled.ruleId),
    )
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id));

  for (const scheduled of due) {
    scheduled.status = "processed";
    const dependencyId = String(scheduled.payload.dependencyId ?? "");
    const dependency = campaign.dependencies.find((candidate) => candidate.id === dependencyId);
    if (dependency) {
      dependency.status = "resolved";
      dependency.resolvedAt = campaign.clock.ts;
    }
    const recordId = makeId("message", scheduled.id, "resolution");
    campaign.records.messages.push({
      id: recordId,
      direction: "received",
      from: dependency?.requestedFrom ?? "External actor",
      to: campaign.player.displayName,
      subject: `Response: ${String(scheduled.payload.subject ?? scheduled.payload.title ?? "Pending item")}`,
      body: "The requested external response has arrived. Review the record before taking further action.",
      ts: campaign.clock.ts,
      immutable: true,
      status: "received",
    });
    const resolutionEventId = makeId("evt", scheduled.id, "resolved");
    campaign.eventLog.push({
      id: resolutionEventId,
      ts: campaign.clock.ts,
      type: "dependency.resolved",
      actor: dependency?.requestedFrom ?? "External actor",
      source: scheduled.ruleId,
      affectedIds: [recordId, ...(dependency ? [dependency.id] : [])],
      payload: { scheduledEventId: scheduled.id, dependencyId: dependency?.id ?? null },
      visibility: "player",
      causationId: scheduled.causeEventId,
      correlationId: scheduled.causeEventId,
      stateVersionBefore,
      stateVersionAfter,
    });
    createdIds.push(recordId, resolutionEventId);
  }

  return createdIds;
}
