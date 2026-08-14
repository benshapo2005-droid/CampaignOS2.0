export type ScheduledRuleExecutor = "generic_dependency_resolution" | "scenario_dependency_response";

const SCHEDULED_RULE_DISPATCH = new Map<string, ScheduledRuleExecutor>([
  ["generic.dependency_due", "generic_dependency_resolution"],
  ["generic.response_due", "generic_dependency_resolution"],
  ["generic.review_due", "generic_dependency_resolution"],
  ["scenario.dependency_response", "scenario_dependency_response"],
]);

export function resolveScheduledRule(ruleId: string): ScheduledRuleExecutor | null {
  return SCHEDULED_RULE_DISPATCH.get(ruleId) ?? null;
}

export function isScheduledRuleExecutable(ruleId: string): boolean {
  return resolveScheduledRule(ruleId) !== null;
}
