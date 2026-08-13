import type { CampaignState, CommitRequest } from "../kernel/types.ts";
import { makeId, requireText } from "../kernel/util.ts";
import type { DomainMutationResult } from "./types.ts";

export class TaskService {
  create(campaign: CampaignState, request: CommitRequest): DomainMutationResult {
    const title = requireText(request.payload.title, "title");
    const source = typeof request.payload.source === "string" && request.payload.source.trim()
      ? request.payload.source.trim()
      : request.actionId;
    const dueAt = typeof request.payload.dueAt === "string" && request.payload.dueAt.trim()
      ? request.payload.dueAt.trim()
      : null;
    const owner = typeof request.payload.owner === "string" && request.payload.owner.trim()
      ? request.payload.owner.trim()
      : campaign.player.displayName;
    const taskId = makeId("task", campaign.campaignId, request.idempotencyKey);

    campaign.records.tasks.push({
      id: taskId,
      title,
      owner,
      source,
      dueAt,
      status: "open",
      blocker: null,
    });

    return {
      affectedIds: source === request.actionId ? [taskId] : [taskId, source],
      createdIds: [taskId],
      publicEventPayload: { title, owner, source, dueAt },
      scheduledConsequences: [],
    };
  }
}
