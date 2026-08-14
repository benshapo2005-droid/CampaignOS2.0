import { advanceAndCatchUp } from "../kernel/clock.ts";
import { isScheduledRuleExecutable } from "../kernel/scheduled-rules.ts";
import type { CampaignState, CommitResult } from "../kernel/types.ts";

export interface ClockSchedulerAdapter {
  advance(campaign: CampaignState, minutes: number, idempotencyKey: string): CommitResult;
  hasDueEvents(campaign: CampaignState): boolean;
}

export class CatchUpClockSchedulerAdapter implements ClockSchedulerAdapter {
  advance(campaign: CampaignState, minutes: number, idempotencyKey: string) {
    return advanceAndCatchUp(campaign, minutes, idempotencyKey);
  }

  hasDueEvents(campaign: CampaignState) {
    return campaign.scheduledEvents.some(
      (event) =>
        event.status === "pending" &&
        event.dueAt <= campaign.clock.ts &&
        isScheduledRuleExecutable(event.ruleId),
    );
  }
}
