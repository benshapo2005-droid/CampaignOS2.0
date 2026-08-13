import type { ScheduledEvent } from "../kernel/types.ts";

export type DomainMutationResult = {
  affectedIds: string[];
  createdIds: string[];
  publicEventPayload: Record<string, unknown>;
  scheduledConsequences: ScheduledEvent[];
};
