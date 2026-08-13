import type { CampaignState, CommitRequest } from "../kernel/types.ts";
import type { ResolvedActionDefinition } from "../registries/actions.ts";
import type { ScenarioRole } from "../scenario/types.ts";

export type AuthorityContext = {
  campaign: CampaignState;
  role: ScenarioRole;
  payload: Record<string, unknown>;
};

export type ActionValidationContext = {
  campaign: CampaignState;
  role: ScenarioRole;
  definition: ResolvedActionDefinition;
  request: CommitRequest;
};

export type PrerequisiteContext = Pick<AuthorityContext, "campaign" | "payload">;
