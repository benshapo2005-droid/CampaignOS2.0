import type { CampaignState, CommitRequest, DependencyRecord } from "../kernel/types.ts";
import { addMinutes, makeId, requireText } from "../kernel/util.ts";
import type { DomainMutationResult } from "./types.ts";

export class CorrespondenceService {
  send(campaign: CampaignState, request: CommitRequest, sourceEventId: string): DomainMutationResult {
    const subject = requireText(request.payload.subject, "subject");
    const body = requireText(request.payload.body, "body");
    const to = typeof request.payload.to === "string" && request.payload.to.trim()
      ? request.payload.to.trim()
      : "Primary counterpart";
    const messageId = makeId("message", campaign.campaignId, request.idempotencyKey);
    const dependencyId = makeId("dependency", messageId, "response");
    const scheduledId = makeId("scheduled", messageId, "callback");
    campaign.records.messages.push({
      id: messageId,
      direction: "sent",
      from: campaign.player.displayName,
      to,
      subject,
      body,
      ts: campaign.clock.ts,
      immutable: true,
      status: "sent",
    });
    const dependency: DependencyRecord = {
      id: dependencyId,
      type: "callback",
      title: `Await response: ${subject}`,
      requestedFrom: to,
      createdAt: campaign.clock.ts,
      dueAt: addMinutes(campaign.clock.ts, 120),
      status: "pending",
      resolvedAt: null,
      sourceEventId,
    };
    campaign.dependencies.push(dependency);
    const scheduled = {
      id: scheduledId,
      dueAt: dependency.dueAt!,
      ruleId: "generic.response_due",
      causeEventId: sourceEventId,
      status: "pending" as const,
      payload: { dependencyId, subject, replyToMessageId: messageId },
      fingerprint: `generic.response_due:${messageId}`,
    };
    return {
      affectedIds: [messageId, dependencyId, scheduledId],
      createdIds: [messageId, dependencyId, scheduledId],
      publicEventPayload: { to, subject, body },
      scheduledConsequences: [scheduled],
    };
  }
}
