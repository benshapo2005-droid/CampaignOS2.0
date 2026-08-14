import assert from "node:assert/strict";
import test from "node:test";

import { startLocalDemoServer } from "../tools/local-demo/http-server.ts";

type Campaign = {
  campaignId: string;
  stateVersion: number;
  clock: { ts: string; [key: string]: unknown };
  activeScene: null | {
    transcript: Array<{ speaker: string; text: string }>;
    [key: string]: unknown;
  };
  records: {
    messages: Array<{
      direction: string;
      from: string;
      to: string;
      subject: string;
      body: string;
      immutable: boolean;
      status: string;
      [key: string]: unknown;
    }>;
    tasks: Array<{
      id: string;
      title: string;
      source: string;
      status: string;
      [key: string]: unknown;
    }>;
    documents: Array<Record<string, unknown>>;
    interactions: Array<{
      id: string;
      summary: string;
      followUpIds: string[];
      [key: string]: unknown;
    }>;
    [key: string]: unknown;
  };
  dependencySummaries: Array<{
    id: string;
    title: string;
    status: string;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
};

type Receipt = {
  idempotencyKey: string;
  actionId: string;
  eventId: string;
  createdIds: string[];
  stateVersionAfter: number;
  committedAt: string;
};

type ApiEnvelope = {
  apiVersion: string;
  requestId: string;
  data?: {
    campaigns?: Array<{ id: string }>;
    packs?: Array<{ id: string }>;
    campaign?: Campaign;
    receipt?: Receipt;
    replayed?: boolean;
  };
  error?: { code: string; message: string; latestVersion?: number };
};

const FORBIDDEN_CAMPAIGN_KEYS = new Set([
  "eventlog",
  "scheduledevents",
  "dependencies",
  "actionreceipts",
  "migrations",
  "hiddengmstate",
  "npcmotives",
  "privateclocks",
  "futureplans",
  "prompts",
  "systemprompt",
]);

async function get(origin: string, path: string) {
  const response = await fetch(origin + path, { headers: { authorization: "Bearer local-demo" } });
  return { response, body: await response.json() as ApiEnvelope };
}

async function post(origin: string, input: Record<string, unknown>) {
  const response = await fetch(`${origin}/api/v1/simulation`, {
    method: "POST",
    headers: {
      authorization: "Bearer local-demo",
      "content-type": "application/json",
    },
    body: JSON.stringify(input),
  });
  return { response, body: await response.json() as ApiEnvelope };
}

function campaignFrom(body: ApiEnvelope) {
  assert.ok(body.data?.campaign);
  assertNoForbiddenKeys(body.data.campaign);
  return body.data.campaign;
}

function assertNoForbiddenKeys(value: unknown, path = "campaign") {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoForbiddenKeys(item, `${path}[${index}]`));
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, nested] of Object.entries(value)) {
    assert.equal(
      FORBIDDEN_CAMPAIGN_KEYS.has(key.toLowerCase()),
      false,
      `${path}.${key} exposes an authoritative or hidden field`,
    );
    assertNoForbiddenKeys(nested, `${path}.${key}`);
  }
}

test("the loopback HTTP API preserves the authoritative Navy JAG journey across retries, catch-up, and reset", async (t) => {
  const server = await startLocalDemoServer({ port: 0 });
  t.after(() => server.close());
  const { origin, campaignId } = server;

  const bootstrap = await get(origin, "/api/v1/simulation");
  assert.equal(bootstrap.response.status, 200);
  assert.equal(bootstrap.body.apiVersion, "1");
  assert.deepEqual(bootstrap.body.data?.packs?.map(({ id }) => id), [
    "navy-jag-career",
    "congressional-office",
    "diplomatic-crisis",
    "custom-sandbox",
  ]);

  const opened = await get(origin, `/api/v1/simulation?campaignId=${encodeURIComponent(campaignId)}`);
  assert.equal(opened.response.status, 200);
  const initialCampaign = campaignFrom(opened.body);
  assert.equal(initialCampaign.stateVersion, 0);
  assert.equal(initialCampaign.clock.ts, "2030-09-06T11:21:00.000Z");
  const operatingBrief = initialCampaign.records.documents.find(({ title }) => title === "Operating brief");
  assert.ok(operatingBrief);
  assert.deepEqual(Object.keys(operatingBrief).sort(), [
    "body",
    "createdAt",
    "id",
    "kind",
    "provenance",
    "status",
    "title",
    "version",
  ]);

  let expectedVersion = initialCampaign.stateVersion;
  const message = await post(origin, {
    operation: "commit",
    campaignId,
    request: {
      actionId: "send_message",
      expectedVersion,
      idempotencyKey: "demo-message-1",
      confirmed: true,
      payload: { subject: "Status", body: "Requesting review guidance." },
    },
  });
  assert.equal(message.response.status, 200);
  const messageCampaign = campaignFrom(message.body);
  expectedVersion = messageCampaign.stateVersion;
  const outboundMessages = messageCampaign.records.messages.filter(({ direction, from, to, subject, body, immutable, status }) =>
    direction === "sent"
    && from === "Alex Morgan"
    && to === "Primary counterpart"
    && subject === "Status"
    && body === "Requesting review guidance."
    && immutable === true
    && status === "sent"
  );
  assert.equal(outboundMessages.length, 1);
  const outboundMessage = outboundMessages[0];
  assert.deepEqual({
    direction: outboundMessage.direction,
    from: outboundMessage.from,
    to: outboundMessage.to,
    subject: outboundMessage.subject,
    body: outboundMessage.body,
    immutable: outboundMessage.immutable,
    status: outboundMessage.status,
  }, {
    direction: "sent",
    from: "Alex Morgan",
    to: "Primary counterpart",
    subject: "Status",
    body: "Requesting review guidance.",
    immutable: true,
    status: "sent",
  });

  const started = await post(origin, {
    operation: "commit",
    campaignId,
    request: {
      actionId: "start_call",
      expectedVersion,
      idempotencyKey: "demo-scene-start-1",
      confirmed: true,
      payload: { participant: "Supervisor", purpose: "Review advice" },
    },
  });
  assert.equal(started.response.status, 200);
  expectedVersion = campaignFrom(started.body).stateVersion;

  const sceneTurnRequest = {
    operation: "commit",
    campaignId,
    request: {
      actionId: "core.scene_turn",
      expectedVersion,
      idempotencyKey: "demo-scene-turn-1",
      confirmed: false,
      payload: { playerText: "What do you need next?" },
    },
  };
  const sceneTurn = await post(origin, sceneTurnRequest);
  assert.equal(sceneTurn.response.status, 200);
  const sceneTurnCampaign = campaignFrom(sceneTurn.body);
  assert.equal(sceneTurnCampaign.activeScene?.transcript[1]?.text,
    "Supervisor considers the request. “Let’s make sure I understand what you need on Review advice, and what remains unresolved.”");
  assert.deepEqual(sceneTurnCampaign.activeScene?.transcript.map(({ speaker }) => speaker), ["player", "npc"]);
  expectedVersion = sceneTurnCampaign.stateVersion;

  const replay = await post(origin, sceneTurnRequest);
  assert.equal(replay.response.status, 200);
  assert.equal(replay.body.data?.replayed, true);
  const originalSceneTurnReceipt = sceneTurn.body.data?.receipt;
  assert.ok(originalSceneTurnReceipt);
  assert.equal(originalSceneTurnReceipt.idempotencyKey, "demo-scene-turn-1");
  const replayedSceneTurnReceipt = replay.body.data?.receipt;
  assert.ok(replayedSceneTurnReceipt);
  assert.deepEqual(replayedSceneTurnReceipt, originalSceneTurnReceipt);
  assert.equal(campaignFrom(replay.body).activeScene?.transcript.length, 2);

  const idempotencyConflict = await post(origin, {
    ...sceneTurnRequest,
    request: {
      ...sceneTurnRequest.request,
      payload: { playerText: "This changed retry must be rejected." },
    },
  });
  assert.equal(idempotencyConflict.response.status, 409);
  assert.equal(idempotencyConflict.body.error?.code, "IDEMPOTENCY_CONFLICT");

  const stale = await post(origin, {
    operation: "commit",
    campaignId,
    request: {
      actionId: "send_message",
      expectedVersion: 0,
      idempotencyKey: "demo-stale-message-1",
      confirmed: true,
      payload: { subject: "Stale", body: "This mutation must not commit." },
    },
  });
  assert.equal(stale.response.status, 409);
  assert.equal(stale.body.error?.code, "STATE_CONFLICT");
  assert.equal(stale.body.error?.latestVersion, expectedVersion);

  const closed = await post(origin, {
    operation: "commit",
    campaignId,
    request: {
      actionId: "core.close_scene",
      expectedVersion,
      idempotencyKey: "demo-scene-close-1",
      confirmed: true,
      payload: { summary: "Supervisor requested the draft and authority.", createFollowUp: true },
    },
  });
  assert.equal(closed.response.status, 200);
  const closedCampaign = campaignFrom(closed.body);
  expectedVersion = closedCampaign.stateVersion;
  assert.equal(closedCampaign.activeScene, null);
  const closedInteraction = closedCampaign.records.interactions.find(({ summary }) =>
    summary === "Supervisor requested the draft and authority."
  );
  assert.ok(closedInteraction);
  const requestedFollowUp = closedCampaign.records.tasks.find(({ title }) =>
    title === "Follow up after Review advice"
  );
  assert.ok(requestedFollowUp);
  assert.equal(requestedFollowUp.status, "open");
  assert.equal(requestedFollowUp.source, closedInteraction.id);
  assert.deepEqual(closedInteraction.followUpIds, [requestedFollowUp.id]);

  const requested = await post(origin, {
    operation: "commit",
    campaignId,
    request: {
      actionId: "core.request_dependency",
      expectedVersion,
      idempotencyKey: "demo-dependency-request-1",
      confirmed: true,
      payload: {
        type: "approval",
        title: "Supervisor approval",
        requestedFrom: "Supervisor",
        dueAt: "2030-09-06T14:00:00.000Z",
      },
    },
  });
  assert.equal(requested.response.status, 200);
  const requestedCampaign = campaignFrom(requested.body);
  expectedVersion = requestedCampaign.stateVersion;
  const dependencyId = requestedCampaign.dependencySummaries
    .find((item) => item.title === "Supervisor approval")?.id;
  assert.ok(dependencyId);

  const cancelled = await post(origin, {
    operation: "commit",
    campaignId,
    request: {
      actionId: "core.cancel_dependency",
      expectedVersion,
      idempotencyKey: "demo-dependency-cancel-1",
      confirmed: true,
      payload: { dependencyId },
    },
  });
  assert.equal(cancelled.response.status, 200);
  const cancelledCampaign = campaignFrom(cancelled.body);
  expectedVersion = cancelledCampaign.stateVersion;
  const supervisorApprovals = cancelledCampaign.dependencySummaries
    .filter(({ title }) => title === "Supervisor approval");
  assert.equal(supervisorApprovals.length, 1);
  assert.equal(supervisorApprovals[0]?.status, "cancelled");

  const catchUpRequested = await post(origin, {
    operation: "commit",
    campaignId,
    request: {
      actionId: "core.request_dependency",
      expectedVersion,
      idempotencyKey: "demo-dependency-catchup-1",
      confirmed: true,
      payload: {
        type: "information_request",
        title: "External status response",
        requestedFrom: "Records office",
        dueAt: "2030-09-06T12:00:00.000Z",
      },
    },
  });
  assert.equal(catchUpRequested.response.status, 200);
  const catchUpRequestedCampaign = campaignFrom(catchUpRequested.body);
  expectedVersion = catchUpRequestedCampaign.stateVersion;
  const isExternalResponse = (message: Campaign["records"]["messages"][number]) =>
    message.direction === "received" && message.from === "Records office";
  assert.equal(catchUpRequestedCampaign.dependencySummaries
    .find(({ title }) => title === "External status response")?.status, "resolved");
  assert.equal(catchUpRequestedCampaign.records.messages.filter(isExternalResponse).length, 1);

  const advanced = await post(origin, {
    operation: "advance",
    campaignId,
    expectedVersion,
    minutes: 60,
    idempotencyKey: "demo-clock-advance-1",
  });
  assert.equal(advanced.response.status, 200);
  const finalCampaign = campaignFrom(advanced.body);
  expectedVersion = finalCampaign.stateVersion;
  assert.equal(
    Date.parse(finalCampaign.clock.ts) - Date.parse(catchUpRequestedCampaign.clock.ts),
    60 * 60 * 1_000,
  );
  assert.equal(finalCampaign.dependencySummaries
    .find(({ title }) => title === "External status response")?.status, "resolved");
  assert.equal(finalCampaign.records.messages.filter(isExternalResponse).length, 1);

  const reloaded = await get(origin, `/api/v1/simulation?campaignId=${encodeURIComponent(campaignId)}`);
  assert.equal(reloaded.response.status, 200);
  assert.deepEqual(campaignFrom(reloaded.body), finalCampaign);
  assert.equal(campaignFrom(reloaded.body).stateVersion, expectedVersion);

  await server.close();
  const resetServer = await startLocalDemoServer({ port: 0 });
  t.after(() => resetServer.close());
  const reset = await get(resetServer.origin,
    `/api/v1/simulation?campaignId=${encodeURIComponent(resetServer.campaignId)}`);
  assert.equal(reset.response.status, 200);
  const resetCampaign = campaignFrom(reset.body);
  assert.equal(resetCampaign.stateVersion, 0);
  assert.equal(resetCampaign.clock.ts, "2030-09-06T11:21:00.000Z");
  assert.equal(resetCampaign.activeScene, null);
  assert.deepEqual(resetCampaign, initialCampaign);
});
