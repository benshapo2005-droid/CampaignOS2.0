import { resolveActionDefinition } from "../registries/actions.ts";
import { actionHandlerRegistry } from "../registries/action-handlers.ts";
import { actionValidatorRegistry } from "../registries/action-validators.ts";
import type { ScenarioPack } from "../scenario/types.ts";
import type {
  ActionReceipt,
  CampaignState,
  CommitRequest,
  CommitResult,
  ScheduledEvent,
} from "./types.ts";
import { addMinutes, cloneCampaign, fingerprint, makeId } from "./util.ts";
import { processDueScheduledEvents } from "./catch-up.ts";

export class IdempotencyConflictError extends Error {
  code = "IDEMPOTENCY_CONFLICT";
}

export class StateConflictError extends Error {
  code = "STATE_CONFLICT";
  latestVersion: number;

  constructor(latestVersion: number) {
    super(`Expected state version does not match current version ${latestVersion}`);
    this.latestVersion = latestVersion;
  }
}

export function commitAction(
  current: CampaignState,
  pack: ScenarioPack,
  request: CommitRequest,
): CommitResult {
  const requestFingerprint = actionRequestFingerprint(request);
  const replay = findActionReplay(current, request, requestFingerprint);
  if (replay) return { campaign: current, receipt: replay, replayed: true };

  if (request.expectedVersion !== current.stateVersion) {
    throw new StateConflictError(current.stateVersion);
  }

  const action = resolveActionDefinition(pack, request.actionId);
  if (!action.consequential) {
    throw new Error(`${action.label} is reversible preparation and cannot enter authoritative state directly`);
  }
  const role = pack.roles.find((candidate) => candidate.id === current.player.roleId);
  if (!role) throw new Error(`Role ${current.player.roleId} is unavailable in the active Scenario Pack`);
  actionValidatorRegistry.evaluate(action.validatorId, {
    campaign: current,
    role,
    definition: action,
    request,
  });

  const campaign = cloneCampaign(current);
  const versionBefore = campaign.stateVersion;
  const versionAfter = versionBefore + 1;
  const eventId = makeId("evt", campaign.campaignId, request.idempotencyKey);
  const createdIds: string[] = [];
  const handler = actionHandlerRegistry.resolve(action.handlerId);
  if (!handler.execute) {
    throw new Error(`Consequential handler ${action.handlerId} has no registered executor`);
  }
  const mutation = handler.execute(campaign, request, eventId);
  createdIds.push(...mutation.createdIds);
  for (const scheduled of mutation.scheduledConsequences) enqueueScheduled(campaign, scheduled);
  const affectedIds = mutation.affectedIds;
  const timeCost = action.timeCostMinutes;
  campaign.clock.ts = addMinutes(campaign.clock.ts, timeCost);
  campaign.clock.lastEvaluationAt = campaign.clock.ts;
  campaign.stateVersion = versionAfter;
  campaign.eventLog.push({
    id: eventId,
    ts: campaign.clock.ts,
    type: handler.eventType,
    actor: campaign.player.displayName,
    source: request.actionId,
    affectedIds,
    payload: mutation.publicEventPayload,
    visibility: "player",
    causationId: typeof request.payload.causationId === "string" ? request.payload.causationId : null,
    correlationId: typeof request.payload.correlationId === "string" ? request.payload.correlationId : eventId,
    stateVersionBefore: versionBefore,
    stateVersionAfter: versionAfter,
  });
  createdIds.push(...processDueScheduledEvents(campaign, versionBefore, versionAfter));

  const receipt: ActionReceipt = {
    idempotencyKey: request.idempotencyKey,
    requestFingerprint,
    actionId: request.actionId,
    eventId,
    createdIds,
    stateVersionAfter: versionAfter,
    committedAt: campaign.clock.ts,
  };
  campaign.actionReceipts.push(receipt);
  return { campaign, receipt, replayed: false };
}

export function findActionReplay(
  current: CampaignState,
  request: CommitRequest,
  requestFingerprint = actionRequestFingerprint(request),
): ActionReceipt | null {
  const existing = current.actionReceipts.find(
    (receipt) => receipt.idempotencyKey === request.idempotencyKey,
  );
  if (existing) {
    const legacySceneFingerprint = legacySceneRequestFingerprint(current, existing, request);
    if (existing.requestFingerprint !== requestFingerprint && existing.requestFingerprint !== legacySceneFingerprint) {
      throw new IdempotencyConflictError(
        `Idempotency key ${request.idempotencyKey} was already used for a different payload`,
      );
    }
    return existing;
  }
  return null;
}

function legacySceneRequestFingerprint(
  current: CampaignState,
  receipt: ActionReceipt,
  request: CommitRequest,
) {
  if (request.actionId !== "core.scene_turn" || !request.trustedServerFields?.includes("npcText")) return null;
  const event = current.eventLog.find((candidate) => candidate.id === receipt.eventId);
  const npcText = event?.payload.npcText;
  if (typeof npcText !== "string" || !npcText.trim()) return null;
  return fingerprint({
    actionId: request.actionId,
    payload: { ...request.payload, npcText },
  });
}

function actionRequestFingerprint(request: CommitRequest) {
  const serverFields = new Set(request.trustedServerFields ?? []);
  const clientPayload = Object.fromEntries(
    Object.entries(request.payload).filter(([field]) => !serverFields.has(field)),
  );
  return fingerprint({ actionId: request.actionId, payload: clientPayload });
}

function enqueueScheduled(campaign: CampaignState, scheduled: ScheduledEvent) {
  if (campaign.scheduledEvents.some((event) => event.fingerprint === scheduled.fingerprint)) return;
  campaign.scheduledEvents.push(scheduled);
}
