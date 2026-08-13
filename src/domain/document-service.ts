import type { CampaignState, CommitRequest } from "../kernel/types.ts";
import { addMinutes, makeId, requireText } from "../kernel/util.ts";
import type { DomainMutationResult } from "./types.ts";

export class DocumentService {
  submit(campaign: CampaignState, request: CommitRequest, sourceEventId: string): DomainMutationResult {
    const title = requireText(request.payload.title, "title");
    const body = requireText(request.payload.body, "body");
    const reviewer = typeof request.payload.reviewer === "string" && request.payload.reviewer.trim()
      ? request.payload.reviewer.trim()
      : "Supervisor";
    const documentId = makeId("document", campaign.campaignId, request.idempotencyKey);
    const dependencyId = makeId("dependency", documentId, "review");
    const scheduledId = makeId("scheduled", documentId, "review");
    const dueAt = addMinutes(campaign.clock.ts, 1_440);
    campaign.records.documents.push({
      id: documentId,
      title,
      kind: typeof request.payload.kind === "string" ? request.payload.kind : "submission",
      status: "submitted",
      version: 1,
      body,
      provenance: `Committed by ${campaign.player.displayName}`,
      createdAt: campaign.clock.ts,
    });
    campaign.dependencies.push({
      id: dependencyId,
      type: "review",
      title: `Await review: ${title}`,
      requestedFrom: reviewer,
      createdAt: campaign.clock.ts,
      dueAt,
      status: "pending",
      resolvedAt: null,
      sourceEventId,
    });
    const scheduled = {
      id: scheduledId,
      dueAt,
      ruleId: "generic.review_due",
      causeEventId: sourceEventId,
      status: "pending" as const,
      payload: { dependencyId, title, documentId },
      fingerprint: `generic.review_due:${documentId}`,
    };
    return {
      affectedIds: [documentId, dependencyId, scheduledId],
      createdIds: [documentId, dependencyId, scheduledId],
      publicEventPayload: { title, kind: request.payload.kind ?? "submission", reviewer },
      scheduledConsequences: [scheduled],
    };
  }
}
