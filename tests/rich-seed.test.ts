import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { advanceAndCatchUp, createCampaign } from "../src/kernel/index.ts";
import { validateScenarioPackDeep } from "../src/schemas/scenario-pack.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";
import type { ScenarioPack } from "../src/scenario/types.ts";

const START = "2031-06-01T10:15:00.000Z";

function richPack(): ScenarioPack {
  const pack = structuredClone(getScenarioPack("custom-sandbox")) as unknown as Record<string, unknown>;
  pack.id = "synthetic-rich";
  pack.name = "Synthetic Rich Scenario";
  pack.seed = {
    clock: { ts: "2030-01-01T09:00:00.000Z", timezone: "UTC", location: "Pack room" },
    messages: [
      {
        key: "arrival",
        direction: "received",
        from: "Chief Rivera",
        to: "Alex Morgan",
        subject: "Arrival instructions",
        body: "Report to the operations room.",
        tsOffsetMinutes: -15,
      },
    ],
    tasks: [
      {
        key: "review",
        title: "Review the arrival packet",
        owner: "Alex Morgan",
        source: "arrival",
        dueOffsetMinutes: 120,
        status: "blocked",
        blocker: "records_request",
      },
    ],
    calendar: [
      {
        key: "orientation",
        title: "Operations orientation",
        startOffsetMinutes: 30,
        endOffsetMinutes: 75,
        location: "Operations room",
      },
    ],
    people: [
      {
        key: "chief",
        name: "Chief Rivera",
        role: "Operations chief",
        organization: "Synthetic Office",
        lastInteractionOffsetMinutes: -30,
        relationshipEvidence: ["Assigned as the player's supervisor."],
      },
    ],
    matters: [
      {
        key: "intake",
        title: "Initial intake",
        type: "case",
        summary: "The first synthetic matter.",
        linkedRecords: ["arrival", "review", "orientation", "chief"],
      },
    ],
    documents: [
      {
        key: "packet",
        title: "Arrival packet",
        kind: "reference",
        body: "Synthetic operating instructions.",
        provenance: "arrival",
        createdOffsetMinutes: -20,
      },
    ],
    knowledge: [
      {
        key: "reported_arrival",
        classification: "REPORTED",
        statement: "The chief requested an immediate arrival.",
        provenance: "arrival",
      },
    ],
    relationships: [
      { person: "chief", evidence: ["Assigned as the player's supervisor."] },
    ],
    dependencies: [
      {
        key: "records_request",
        type: "information_request",
        title: "Records response",
        requestedFrom: "chief",
        createdOffsetMinutes: 0,
        dueOffsetMinutes: 60,
      },
    ],
    scheduledConsequences: [
      {
        key: "records_response",
        dueOffsetMinutes: 90,
        ruleId: "scenario.dependency_response",
        dependency: "records_request",
        message: {
          from: "Chief Rivera",
          to: "Alex Morgan",
          subject: "Records response",
          body: "The requested records are ready.",
        },
      },
    ],
    sceneProfiles: [
      { person: "chief", responses: ["State your question.", "I will check the record."] },
    ],
  };
  return pack as unknown as ScenarioPack;
}

test("rich seed hydrates deterministic campaign-scoped IDs, minute offsets, and resolved links", () => {
  const pack = richPack();
  const campaign = createCampaign({
    campaignId: "cmp-rich",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan", pronouns: "they/them" },
    startAt: START,
    initialConditions: { location: "Ignored room", briefing: "Ignored briefing" },
  });
  const replay = createCampaign({
    campaignId: "cmp-rich",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan", pronouns: "they/them" },
    startAt: START,
  });
  const otherCampaign = createCampaign({
    campaignId: "cmp-rich-other",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan", pronouns: "they/them" },
    startAt: START,
  });

  assert.deepEqual(campaign.records, replay.records);
  assert.notEqual(campaign.records.messages[0]?.id, otherCampaign.records.messages[0]?.id);
  assert.match(campaign.records.messages[0]?.id ?? "", /^message-/);
  assert.match(campaign.dependencies[0]?.id ?? "", /^dependency-/);
  assert.equal(campaign.clock.location, "Pack room");
  assert.equal(campaign.records.messages[0]?.body, "Report to the operations room.");
  assert.equal(campaign.records.messages[0]?.ts, "2031-06-01T10:00:00.000Z");
  assert.equal(campaign.records.tasks[0]?.dueAt, "2031-06-01T12:15:00.000Z");
  assert.equal(campaign.records.calendar[0]?.startAt, "2031-06-01T10:45:00.000Z");
  assert.equal(campaign.records.calendar[0]?.endAt, "2031-06-01T11:30:00.000Z");
  assert.equal(campaign.records.people[0]?.lastInteractionAt, "2031-06-01T09:45:00.000Z");
  assert.equal(campaign.records.documents[0]?.createdAt, "2031-06-01T09:55:00.000Z");
  assert.equal(campaign.dependencies[0]?.createdAt, START);
  assert.equal(campaign.dependencies[0]?.dueAt, "2031-06-01T11:15:00.000Z");
  assert.equal(campaign.scheduledEvents[0]?.dueAt, "2031-06-01T11:45:00.000Z");

  const messageId = campaign.records.messages[0]!.id;
  const taskId = campaign.records.tasks[0]!.id;
  const calendarId = campaign.records.calendar[0]!.id;
  const personId = campaign.records.people[0]!.id;
  const dependencyId = campaign.dependencies[0]!.id;
  const createdEventId = campaign.eventLog[0]!.id;
  assert.equal(campaign.records.tasks[0]?.source, messageId);
  assert.equal(campaign.records.tasks[0]?.blocker, dependencyId);
  assert.deepEqual(campaign.records.matters[0]?.linkedIds, [messageId, taskId, calendarId, personId]);
  assert.equal(campaign.records.documents[0]?.provenance, messageId);
  assert.equal(campaign.knowledge[0]?.provenance, messageId);
  assert.deepEqual(campaign.relationships, {
    [personId]: { evidence: ["Assigned as the player's supervisor."] },
  });
  assert.equal(campaign.dependencies[0]?.requestedFrom, personId);
  assert.equal(campaign.dependencies[0]?.sourceEventId, createdEventId);
  assert.equal(campaign.scheduledEvents[0]?.causeEventId, createdEventId);
  assert.equal(campaign.scheduledEvents[0]?.status, "pending");
  assert.deepEqual(campaign.scheduledEvents[0]?.payload, {
    dependencyId,
    from: "Chief Rivera",
    to: "Alex Morgan",
    subject: "Records response",
    body: "The requested records are ready.",
  });
  assert.match(campaign.scheduledEvents[0]?.fingerprint ?? "", /^[0-9a-f]{8}$/);
  assert.deepEqual(campaign.records.interactions, []);
});

test("registered scenario dependency responses deliver their declared message when due", () => {
  const campaign = createCampaign({
    campaignId: "cmp-rich-pending",
    pack: richPack(),
    roleId: "player",
    identity: { displayName: "Alex Morgan", pronouns: "they/them" },
    startAt: START,
  });
  const initialMessageCount = campaign.records.messages.length;

  const advanced = advanceAndCatchUp(campaign, 90, "advance-rich-response").campaign;

  assert.equal(advanced.clock.ts, "2031-06-01T11:45:00.000Z");
  assert.equal(advanced.scheduledEvents[0]?.status, "processed");
  assert.equal(advanced.dependencies[0]?.status, "resolved");
  assert.equal(advanced.dependencies[0]?.resolvedAt, "2031-06-01T11:45:00.000Z");
  assert.equal(advanced.records.messages.length, initialMessageCount + 1);
  assert.deepEqual(advanced.records.messages.at(-1), {
    id: advanced.actionReceipts.at(-1)?.createdIds[0],
    direction: "received",
    from: "Chief Rivera",
    to: "Alex Morgan",
    subject: "Records response",
    body: "The requested records are ready.",
    ts: "2031-06-01T11:45:00.000Z",
    immutable: true,
    status: "received",
  });
  assert.equal(advanced.eventLog.filter((event) => event.type === "dependency.resolved").length, 1);
});

test("scheduled message fields cannot override authoritative dependency linkage", () => {
  const cleanCampaign = createCampaign({
    campaignId: "cmp-rich-payload",
    pack: richPack(),
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: START,
  });
  const pack = richPack() as unknown as {
    seed: { scheduledConsequences: Array<{ message: Record<string, unknown> }> };
  };
  pack.seed.scheduledConsequences[0]!.message.dependencyId = "dependency-forged";
  pack.seed.scheduledConsequences[0]!.message.unexpected = "server-payload-injection";

  const campaign = createCampaign({
    campaignId: "cmp-rich-payload",
    pack: pack as unknown as ScenarioPack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: START,
  });

  assert.equal(campaign.scheduledEvents[0]?.payload.dependencyId, campaign.dependencies[0]?.id);
  assert.equal("unexpected" in campaign.scheduledEvents[0]!.payload, false);
  assert.equal(campaign.scheduledEvents[0]?.fingerprint, cleanCampaign.scheduledEvents[0]?.fingerprint);
});

test("clock-only seed preserves the existing fallback campaign byte for byte", () => {
  const expected = JSON.parse(
    readFileSync(new URL("./fixtures/clock-only-campaign.json", import.meta.url), "utf8"),
  );
  const campaign = createCampaign({
    campaignId: "cmp-clock-only",
    pack: getScenarioPack("custom-sandbox"),
    roleId: "player",
    identity: { displayName: "Alex Morgan", pronouns: "they/them" },
    startAt: START,
    title: "Clock-only fixture",
    initialConditions: { location: "Override room", briefing: "Override brief" },
  });

  assert.deepEqual(campaign, expected);
});

test("rich seed validator accepts the complete typed content model", () => {
  const pack = richPack();
  assert.deepEqual(validateScenarioPackDeep(pack), { ok: true, value: pack, issues: [] });
});

test("rich seed validator rejects duplicate keys across the complete namespace", () => {
  const pack = richPack() as unknown as { seed: { tasks: Array<Record<string, unknown>> } };
  pack.seed.tasks[0]!.key = "arrival";

  const validation = validateScenarioPackDeep(pack);

  assert.equal(validation.ok, false);
  if (validation.ok) return;
  assert.ok(validation.issues.some((item) => item.path === "seed.tasks.0.key" && item.code === "duplicate_key"));
});

test("rich seed validator rejects missing and wrong-kind cross references", () => {
  const missing = richPack() as unknown as { seed: { scheduledConsequences: Array<Record<string, unknown>> } };
  missing.seed.scheduledConsequences[0]!.dependency = "missing_dependency";
  const wrongKind = richPack() as unknown as { seed: { tasks: Array<Record<string, unknown>> } };
  wrongKind.seed.tasks[0]!.source = "chief";

  const missingValidation = validateScenarioPackDeep(missing);
  const wrongKindValidation = validateScenarioPackDeep(wrongKind);

  assert.equal(missingValidation.ok, false);
  assert.equal(wrongKindValidation.ok, false);
  if (missingValidation.ok || wrongKindValidation.ok) return;
  assert.ok(missingValidation.issues.some((item) => item.path === "seed.scheduledConsequences.0.dependency" && item.code === "missing_reference"));
  assert.ok(wrongKindValidation.issues.some((item) => item.path === "seed.tasks.0.source" && item.code === "wrong_reference_kind"));
});

test("rich seed validator rejects invalid statuses and dependency types", () => {
  const pack = richPack() as unknown as {
    seed: { messages: Array<Record<string, unknown>>; dependencies: Array<Record<string, unknown>> };
  };
  pack.seed.messages[0]!.status = "open";
  pack.seed.dependencies[0]!.type = "email";

  const validation = validateScenarioPackDeep(pack);

  assert.equal(validation.ok, false);
  if (validation.ok) return;
  assert.ok(validation.issues.some((item) => item.path === "seed.messages.0.status" && item.code === "invalid_enum"));
  assert.ok(validation.issues.some((item) => item.path === "seed.dependencies.0.type" && item.code === "invalid_enum"));
});

test("rich seed validator treats omitted dependency status as pending", () => {
  const pack = richPack() as unknown as { seed: { dependencies: Array<Record<string, unknown>> } };
  pack.seed.dependencies[0]!.resolvedOffsetMinutes = 30;

  const validation = validateScenarioPackDeep(pack);

  assert.equal(validation.ok, false);
  if (validation.ok) return;
  assert.ok(validation.issues.some((item) =>
    item.path === "seed.dependencies.0.resolvedOffsetMinutes" && item.code === "invalid_status",
  ));
});

test("rich seed validator rejects non-integer offsets and calendar ranges", () => {
  const pack = richPack() as unknown as {
    seed: { tasks: Array<Record<string, unknown>>; calendar: Array<Record<string, unknown>> };
  };
  pack.seed.tasks[0]!.dueOffsetMinutes = Number.MAX_SAFE_INTEGER;
  pack.seed.calendar[0]!.endOffsetMinutes = 30;

  const validation = validateScenarioPackDeep(pack);

  assert.equal(validation.ok, false);
  if (validation.ok) return;
  assert.ok(validation.issues.some((item) => item.path === "seed.tasks.0.dueOffsetMinutes" && item.code === "invalid_offset"));
  assert.ok(validation.issues.some((item) => item.path === "seed.calendar.0.endOffsetMinutes" && item.code === "invalid_range"));
});

test("rich seed validator rejects unknown consequence rules", () => {
  const pack = richPack() as unknown as { seed: { scheduledConsequences: Array<Record<string, unknown>> } };
  pack.seed.scheduledConsequences[0]!.ruleId = "scenario.unknown";

  const validation = validateScenarioPackDeep(pack);

  assert.equal(validation.ok, false);
  if (validation.ok) return;
  assert.ok(validation.issues.some((item) => item.path === "seed.scheduledConsequences.0.ruleId" && item.code === "unknown_rule"));
});

test("rich seed validator rejects malformed content and duplicate person declarations", () => {
  const pack = richPack() as unknown as {
    seed: {
      messages: Array<Record<string, unknown>>;
      relationships: Array<Record<string, unknown>>;
      sceneProfiles: Array<Record<string, unknown>>;
    };
  };
  pack.seed.messages[0]!.subject = "";
  pack.seed.relationships.push({ person: "chief", evidence: ["Duplicate declaration."] });
  pack.seed.sceneProfiles[0]!.responses = [""];

  const validation = validateScenarioPackDeep(pack);

  assert.equal(validation.ok, false);
  if (validation.ok) return;
  assert.ok(validation.issues.some((item) => item.path === "seed.messages.0.subject" && item.code === "invalid_string"));
  assert.ok(validation.issues.some((item) => item.path === "seed.relationships.1.person" && item.code === "duplicate_person"));
  assert.ok(validation.issues.some((item) => item.path === "seed.sceneProfiles.0.responses.0" && item.code === "invalid_string"));
});
