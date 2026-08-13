import type { CalendarRecord, CampaignState, CommitRequest } from "../kernel/types.ts";
import { makeId, requireText } from "../kernel/util.ts";
import type { DomainMutationResult } from "./types.ts";

export class CalendarService {
  schedule(campaign: CampaignState, request: CommitRequest): DomainMutationResult {
    const title = requireText(request.payload.title, "title");
    const startAt = requireTimestamp(request.payload.startAt, "startAt");
    const endAt = requireTimestamp(request.payload.endAt, "endAt");
    if (new Date(endAt).getTime() <= new Date(startAt).getTime()) {
      throw new Error("endAt must be after startAt");
    }
    const calendarId = makeId("calendar", campaign.campaignId, request.idempotencyKey);
    const record: CalendarRecord = {
      id: calendarId,
      title,
      startAt,
      endAt,
      location:
        typeof request.payload.location === "string" && request.payload.location.trim()
          ? request.payload.location.trim()
          : campaign.clock.location,
      status: "scheduled",
    };
    campaign.records.calendar.push(record);
    return mutation([calendarId], [calendarId], {
      title,
      startAt,
      endAt,
      location: record.location,
      status: record.status,
    });
  }

  reschedule(campaign: CampaignState, request: CommitRequest): DomainMutationResult {
    const record = requireScheduledRecord(campaign, request.payload.calendarId);
    const startAt = requireTimestamp(request.payload.startAt, "startAt");
    const endAt = requireTimestamp(request.payload.endAt, "endAt");
    if (new Date(endAt).getTime() <= new Date(startAt).getTime()) {
      throw new Error("endAt must be after startAt");
    }
    record.startAt = startAt;
    record.endAt = endAt;
    if (typeof request.payload.location === "string" && request.payload.location.trim()) {
      record.location = request.payload.location.trim();
    }
    return mutation([record.id], [], {
      calendarId: record.id,
      startAt,
      endAt,
      location: record.location,
    });
  }

  cancel(campaign: CampaignState, request: CommitRequest): DomainMutationResult {
    const record = requireScheduledRecord(campaign, request.payload.calendarId);
    record.status = "cancelled";
    return mutation([record.id], [], { calendarId: record.id, status: record.status });
  }

  conduct(campaign: CampaignState, request: CommitRequest): DomainMutationResult {
    const record = requireScheduledRecord(campaign, request.payload.calendarId);
    if (new Date(campaign.clock.ts).getTime() < new Date(record.startAt).getTime()) {
      throw new Error("A calendar event cannot be conducted before its scheduled start");
    }
    record.status = "completed";
    return mutation([record.id], [], {
      calendarId: record.id,
      title: record.title,
      status: record.status,
    });
  }
}

function requireScheduledRecord(campaign: CampaignState, value: unknown) {
  const calendarId = requireText(value, "calendarId");
  const record = campaign.records.calendar.find((candidate) => candidate.id === calendarId);
  if (!record) throw new Error("Calendar record not found");
  if (record.status !== "scheduled") throw new Error("Only a scheduled calendar record can change");
  return record;
}

function requireTimestamp(value: unknown, field: string) {
  const text = requireText(value, field);
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) throw new Error(`${field} must be a valid timestamp`);
  return date.toISOString();
}

function mutation(
  affectedIds: string[],
  createdIds: string[],
  publicEventPayload: Record<string, unknown>,
): DomainMutationResult {
  return { affectedIds, createdIds, publicEventPayload, scheduledConsequences: [] };
}
