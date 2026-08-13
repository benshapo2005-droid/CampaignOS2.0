import { isVisibleRecord } from "../rules/authority.ts";
import type { PrerequisiteContext } from "../rules/types.ts";

type PrerequisiteRule = (context: PrerequisiteContext, argument: string) => boolean;

const PREREQUISITE_RULES = {
  recordExists: (context, argument) => isVisibleRecord(context.campaign, argument),
  noActiveScene: (context) => context.campaign.activeScene === null,
  activeScene: (context) => context.campaign.activeScene !== null,
  dependencyPending: (context, argument) =>
    context.campaign.dependencies.some(
      (dependency) => dependency.id === argument && dependency.status === "pending",
    ),
} satisfies Record<string, PrerequisiteRule>;

export type PrerequisiteRuleId = keyof typeof PREREQUISITE_RULES;

class PrerequisiteRuleRegistry {
  evaluate(ruleIds: string[], context: PrerequisiteContext): boolean {
    return ruleIds.every((ruleId) => {
      const { id, argument } = parseParameterizedRule(ruleId);
      const rule = PREREQUISITE_RULES[id as PrerequisiteRuleId];
      return rule ? rule(context, argument) : false;
    });
  }

  isRegistered(ruleId: string): boolean {
    return parseParameterizedRule(ruleId).id in PREREQUISITE_RULES;
  }
}

export const prerequisiteRuleRegistry = new PrerequisiteRuleRegistry();

function parseParameterizedRule(value: string) {
  const separator = value.indexOf(":");
  return separator === -1
    ? { id: value, argument: "" }
    : { id: value.slice(0, separator), argument: value.slice(separator + 1) };
}
