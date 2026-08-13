import type { ActionReceipt, CampaignState, CommitResult } from "./types.ts";
import { addMinutes, cloneCampaign, fingerprint, makeId } from "./util.ts";
import { IdempotencyConflictError } from "./actions.ts";

export function advanceAndCatchUp(
  current: CampaignState,
  minutes: number,
  idempotencyKey: string,
): CommitResult {
  if (!Number.isFinite(minutes) || minutes < 0) throw new Error("minutes must be a non-negative number");
  const requestFingerprint = fingerprint({ actionId: "core.advance_time", payload: { minutes } });
  const existing = current.actionReceipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
  if (existing) {
    if (existing.requestFingerprint !== requestFingerprint) {
      throw new IdempotencyConflictError(`Idempotency key ${idempotencyKey} was already used`);
    }
    return { campaign: current, receipt: existing, replayed: true };
  }

  const campaign = cloneCampaign(current);
  const versionBefore = campaign.stateVersion;
  const versionAfter = versionBefore + 1;
  campaign.clock.ts = addMinutes(campaign.clock.ts, minutes);
  campaign.clock.lastEvaluationAt = campaign.clock.ts;
  const eventId = makeId("evt", campaign.campaignId, idempotencyKey);
  const createdIds: string[] = [];
  campaign.eventLog.push({
    id: eventId,
    ts: campaign.clock.ts,
    type: "clock.advanced",
    actor: campaign.player.displayName,
    source: "core.advance_time",
    affectedIds: [campaign.campaignId],
    payload: { minutes },
    visibility: "player",
    causationId: null,
    correlationId: eventId,
    stateVersionBefore: versionBefore,
    stateVersionAfter: versionAfter,
  });

  const due = campaign.scheduledEvents
    .filter((scheduled) => scheduled.status === "pending" && scheduled.dueAt <= campaign.clock.ts)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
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
      stateVersionBefore: versionBefore,
      stateVersionAfter: versionAfter,
    });
    createdIds.push(recordId, resolutionEventId);
  }

  campaign.stateVersion = versionAfter;
  const receipt: ActionReceipt = {
    idempotencyKey,
    requestFingerprint,
    actionId: "core.advance_time",
    eventId,
    createdIds,
    stateVersionAfter: versionAfter,
    committedAt: campaign.clock.ts,
  };
  campaign.actionReceipts.push(receipt);
  return { campaign, receipt, replayed: false };
}
