import assert from "node:assert/strict";
import test from "node:test";

import { commitAction, createCampaign } from "../src/kernel/index.ts";
import { getActionDeclaration } from "../src/registries/actions.ts";
import { getScenarioPack } from "../src/scenario/registry.ts";

function campaignFixture() {
  const pack = getScenarioPack("custom-sandbox");
  return createCampaign({
    campaignId: "cmp-calendar-dependency",
    pack,
    roleId: "player",
    identity: { displayName: "Alex Morgan" },
    startAt: "2030-01-01T09:00:00.000Z",
  });
}

test("scheduling creates a calendar record without conducting an interaction", () => {
  const pack = getScenarioPack("custom-sandbox");
  const result = commitAction(campaignFixture(), pack, {
    actionId: "core.schedule_event",
    expectedVersion: 0,
    idempotencyKey: "schedule-core-1",
    confirmed: true,
    payload: {
      title: "Review meeting",
      startAt: "2030-01-02T14:00:00.000Z",
      endAt: "2030-01-02T14:30:00.000Z",
      location: "Conference room",
    },
  });

  assert.equal(result.campaign.records.calendar.at(-1)?.status, "scheduled");
  assert.equal(result.campaign.records.interactions.length, 0);
  assert.equal(result.campaign.eventLog.at(-1)?.type, "calendar.scheduled");
});

test("conducting is a separate commit from scheduling", () => {
  const pack = getScenarioPack("custom-sandbox");
  const scheduled = commitAction(campaignFixture(), pack, {
    actionId: "core.schedule_event",
    expectedVersion: 0,
    idempotencyKey: "schedule-core-2",
    confirmed: true,
    payload: {
      title: "Status review",
      startAt: "2030-01-01T09:00:00.000Z",
      endAt: "2030-01-01T09:30:00.000Z",
      location: "Office",
    },
  });
  const calendarId = scheduled.campaign.records.calendar.at(-1)!.id;

  const conducted = commitAction(scheduled.campaign, pack, {
    actionId: "core.conduct_event",
    expectedVersion: 1,
    idempotencyKey: "conduct-core-1",
    confirmed: true,
    payload: { calendarId },
  });

  assert.equal(conducted.campaign.records.calendar.at(-1)?.status, "completed");
  assert.equal(conducted.campaign.eventLog.at(-1)?.type, "calendar.conducted");
  assert.equal(conducted.campaign.records.interactions.length, 0);
});

test("a dependency request remains pending and enters the scheduled queue", () => {
  const pack = getScenarioPack("custom-sandbox");
  const result = commitAction(campaignFixture(), pack, {
    actionId: "core.request_dependency",
    expectedVersion: 0,
    idempotencyKey: "dependency-core-1",
    confirmed: true,
    payload: {
      type: "approval",
      title: "Approval from supervisor",
      requestedFrom: "Supervisor",
      dueAt: "2030-01-02T09:00:00.000Z",
    },
  });

  const dependency = result.campaign.dependencies.at(-1)!;
  assert.equal(dependency.status, "pending");
  assert.equal(dependency.type, "approval");
  assert.equal(result.campaign.scheduledEvents.at(-1)?.payload.dependencyId, dependency.id);
  assert.equal(result.campaign.eventLog.at(-1)?.type, "dependency.requested");
});

test("player actions may cancel but cannot resolve an external dependency", () => {
  const pack = getScenarioPack("custom-sandbox");
  const requested = commitAction(campaignFixture(), pack, {
    actionId: "core.request_dependency",
    expectedVersion: 0,
    idempotencyKey: "dependency-core-2",
    confirmed: true,
    payload: {
      type: "external_decision",
      title: "External ruling",
      requestedFrom: "Review board",
    },
  });
  const dependencyId = requested.campaign.dependencies.at(-1)!.id;
  const cancelled = commitAction(requested.campaign, pack, {
    actionId: "core.cancel_dependency",
    expectedVersion: 1,
    idempotencyKey: "dependency-cancel-1",
    confirmed: true,
    payload: { dependencyId },
  });

  assert.equal(cancelled.campaign.dependencies.at(-1)?.status, "cancelled");
  assert.throws(
    () => getActionDeclaration(pack, "core.resolve_dependency"),
    /is not available/,
  );
});
