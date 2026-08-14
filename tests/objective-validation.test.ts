import assert from "node:assert/strict";
import test from "node:test";

import { validateScenarioPackDeep } from "../src/schemas/scenario-pack.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";

function objectivePack(): Record<string, unknown> {
  const pack = structuredClone(getScenarioPack("custom-sandbox")) as unknown as Record<string, unknown>;
  pack.id = "synthetic-objectives";
  pack.name = "Synthetic Objective Scenario";
  pack.seed = {
    clock: { ts: "2030-01-01T09:00:00.000Z" },
    messages: [{ key: "brief", direction: "received", from: "Director", to: "Player", subject: "Brief", body: "Review it." }],
    tasks: [{ key: "review", title: "Review", owner: "Player", source: "brief" }],
    calendar: [{ key: "hearing", title: "Hearing", startOffsetMinutes: 60, endOffsetMinutes: 120, location: "Room 1" }],
    people: [{ key: "director", name: "Director", role: "Supervisor", organization: "Synthetic Office" }],
    matters: [{ key: "case", title: "Case", type: "matter", summary: "Synthetic matter", linkedRecords: ["brief"] }],
    documents: [{ key: "memo", title: "Memo", kind: "brief", status: "draft", body: "Draft", provenance: "brief" }],
    dependencies: [{ key: "approval", type: "approval", title: "Approval", requestedFrom: "director" }],
  };
  pack.objectives = [
    {
      id: "review-record",
      title: "Review the record",
      description: "Complete the seeded review task.",
      playerHint: "Open the task and finish the review.",
      order: 0,
      allOf: [{ kind: "record_status", recordType: "task", record: "review", status: "completed" }],
    },
    {
      id: "secure-approval",
      title: "Secure approval",
      description: "Resolve the approval after reviewing the record.",
      playerHint: "Get the Director's approval.",
      order: 1,
      dependsOn: ["review-record"],
      allOf: [
        { kind: "event_committed", actionId: "start_scene" },
        { kind: "interaction_with", person: "director" },
        { kind: "dependency_status", dependency: "approval", status: "resolved" },
      ],
    },
  ];
  return pack;
}

function issuesFor(pack: Record<string, unknown>) {
  const validation = validateScenarioPackDeep(pack);
  assert.equal(validation.ok, false);
  return validation.ok ? [] : validation.issues;
}

test("objective validation rejects duplicate IDs and duplicate orders", () => {
  const pack = objectivePack();
  const objectives = pack.objectives as Array<Record<string, unknown>>;
  objectives[1]!.id = "review-record";
  objectives[1]!.order = 0;

  const issues = issuesFor(pack);

  assert.ok(issues.some((item) => item.path === "objectives.1.id" && item.code === "duplicate_id"));
  assert.ok(issues.some((item) => item.path === "objectives.1.order" && item.code === "duplicate_order"));
});

test("objective validation rejects missing, self-referential, and cyclic dependencies", () => {
  const missing = objectivePack();
  ((missing.objectives as Array<Record<string, unknown>>)[1]!.dependsOn as string[]) = ["missing-objective"];
  const self = objectivePack();
  ((self.objectives as Array<Record<string, unknown>>)[0]!).dependsOn = ["review-record"];
  const cyclic = objectivePack();
  ((cyclic.objectives as Array<Record<string, unknown>>)[0]!).dependsOn = ["secure-approval"];

  const missingIssues = issuesFor(missing);
  const selfIssues = issuesFor(self);
  const cyclicIssues = issuesFor(cyclic);

  assert.ok(missingIssues.some((item) => item.path === "objectives.1.dependsOn.0" && item.code === "missing_objective"));
  assert.ok(selfIssues.some((item) => item.path === "objectives.0.dependsOn.0" && item.code === "self_dependency"));
  assert.ok(cyclicIssues.some((item) => item.code === "dependency_cycle"));
});

test("objective validation rejects unsupported predicates and undeclared predicate fields", () => {
  const unsupported = objectivePack();
  ((unsupported.objectives as Array<Record<string, unknown>>)[0]!.allOf as Array<Record<string, unknown>>)[0] = {
    kind: "client_claim",
    completed: true,
  };
  const undeclared = objectivePack();
  ((undeclared.objectives as Array<Record<string, unknown>>)[0]!.allOf as Array<Record<string, unknown>>)[0]!.secretRule = "hidden";

  const unsupportedIssues = issuesFor(unsupported);
  const undeclaredIssues = issuesFor(undeclared);

  assert.ok(unsupportedIssues.some((item) => item.path === "objectives.0.allOf.0.kind" && item.code === "unsupported_predicate"));
  assert.ok(undeclaredIssues.some((item) => item.path === "objectives.0.allOf.0.secretRule" && item.code === "undeclared_field"));
});

test("objective validation rejects broken or wrong-kind seed-key references", () => {
  const missingRecord = objectivePack();
  ((missingRecord.objectives as Array<Record<string, unknown>>)[0]!.allOf as Array<Record<string, unknown>>)[0]!.record = "missing-task";
  const wrongRecordKind = objectivePack();
  ((wrongRecordKind.objectives as Array<Record<string, unknown>>)[0]!.allOf as Array<Record<string, unknown>>)[0]!.record = "memo";
  const missingPerson = objectivePack();
  ((missingPerson.objectives as Array<Record<string, unknown>>)[1]!.allOf as Array<Record<string, unknown>>)[1]!.person = "missing-person";
  const missingDependency = objectivePack();
  ((missingDependency.objectives as Array<Record<string, unknown>>)[1]!.allOf as Array<Record<string, unknown>>)[2]!.dependency = "missing-dependency";

  const missingRecordIssues = issuesFor(missingRecord);
  const wrongRecordIssues = issuesFor(wrongRecordKind);
  const missingPersonIssues = issuesFor(missingPerson);
  const missingDependencyIssues = issuesFor(missingDependency);

  assert.ok(missingRecordIssues.some((item) => item.path === "objectives.0.allOf.0.record" && item.code === "missing_reference"));
  assert.ok(wrongRecordIssues.some((item) => item.path === "objectives.0.allOf.0.record" && item.code === "wrong_reference_kind"));
  assert.ok(missingPersonIssues.some((item) => item.path === "objectives.1.allOf.1.person" && item.code === "missing_reference"));
  assert.ok(missingDependencyIssues.some((item) => item.path === "objectives.1.allOf.2.dependency" && item.code === "missing_reference"));
});

test("objective validation rejects malformed objective shape and non-consequential action references", () => {
  const malformed = objectivePack();
  const objective = (malformed.objectives as Array<Record<string, unknown>>)[0]!;
  objective.order = -1;
  objective.allOf = [];
  const reversibleAction = objectivePack();
  ((reversibleAction.objectives as Array<Record<string, unknown>>)[1]!.allOf as Array<Record<string, unknown>>)[0]!.actionId = "open_action";

  const malformedIssues = issuesFor(malformed);
  const actionIssues = issuesFor(reversibleAction);

  assert.ok(malformedIssues.some((item) => item.path === "objectives.0.order" && item.code === "invalid_order"));
  assert.ok(malformedIssues.some((item) => item.path === "objectives.0.allOf" && item.code === "min_items"));
  assert.ok(actionIssues.some((item) => item.path === "objectives.1.allOf.0.actionId" && item.code === "invalid_action"));
});
