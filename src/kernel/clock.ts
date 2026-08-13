import type { ActionReceipt, CampaignState, CommitResult } from "./types.ts";
import { addMinutes, cloneCampaign, fingerprint, makeId } from "./util.ts";
import { IdempotencyConflictError } from "./actions.ts";
import { processDueScheduledEvents } from "./catch-up.ts";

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

  createdIds.push(...processDueScheduledEvents(campaign, versionBefore, versionAfter));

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
