export function isScheduledRuleExecutable(ruleId: string): boolean {
  return ruleId.startsWith("generic.");
}
