import type { AuthorityContext } from "./types.ts";

type AuthorityRule = (context: AuthorityContext, argument: string) => boolean;

const AUTHORITY_RULES = {
  hasAuthorityTag: (context, argument) =>
    Boolean(argument && context.role.authorityTags?.includes(argument)),
  hasAccessTag: (context, argument) =>
    Boolean(argument && context.role.accessTags?.includes(argument)),
  recordVisible: (context, argument) =>
    isVisibleRecord(context.campaign, String(context.payload.recordId ?? argument)),
  selfOrDelegableOwner: (context) =>
    context.payload.owner === undefined ||
    context.payload.owner === context.campaign.player.displayName ||
    context.role.authorityTags?.includes("delegate-work") === true,
} satisfies Record<string, AuthorityRule>;

export type AuthorityRuleId = keyof typeof AUTHORITY_RULES;

export class AuthorityRuleRegistry {
  evaluate(ruleId: string | null, context: AuthorityContext): boolean {
    if (!ruleId) return true;
    const separator = ruleId.indexOf(":");
    const rule = separator === -1 ? ruleId : ruleId.slice(0, separator);
    const argument = separator === -1 ? "" : ruleId.slice(separator + 1);
    const evaluator = AUTHORITY_RULES[rule as AuthorityRuleId];
    return evaluator ? evaluator(context, argument) : false;
  }
}

export const authorityRules = new AuthorityRuleRegistry();
export const authorityRuleRegistry = authorityRules;

export function isVisibleRecord(campaign: AuthorityContext["campaign"], recordId: string) {
  if (!recordId) return false;
  const records = campaign.records;
  return [
    ...records.messages,
    ...records.tasks,
    ...records.calendar,
    ...records.people,
    ...records.matters,
    ...records.documents,
    ...records.interactions,
    ...campaign.dependencies,
    ...campaign.knowledge.filter((item) => item.classification !== "RESTRICTED"),
  ].some((record) => record.id === recordId);
}
