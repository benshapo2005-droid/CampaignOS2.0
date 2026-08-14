import assert from "node:assert/strict";
import test from "node:test";

import {
  type DemoRequestLog,
  startLocalDemoServer,
} from "../tools/local-demo/http-server.ts";

test("demo server binds loopback, serves health, and routes v1 bootstrap", async (t) => {
  const server = await startLocalDemoServer({ port: 0 });
  t.after(() => server.close());

  assert.equal(server.host, "127.0.0.1");
  const health = await fetch(`${server.origin}/healthz`).then((response) => response.json());
  assert.deepEqual(health, { status: "ok", mode: "local_demo" });

  const response = await fetch(`${server.origin}/api/v1/simulation`, {
    headers: { authorization: "Bearer ignored-local-demo-token" },
  });
  const body = await response.json() as {
    apiVersion: string;
    data: { campaigns: Array<{ id: string }> };
  };
  assert.equal(response.status, 200);
  assert.equal(body.apiVersion, "1");
  assert.equal(body.data.campaigns[0]?.id, server.campaignId);
});

test("unsupported demo routes return a typed not-found envelope", async (t) => {
  const server = await startLocalDemoServer({ port: 0 });
  t.after(() => server.close());
  const response = await fetch(`${server.origin}/api/v1/unknown`);
  const body = await response.json() as {
    error: { code: string; message: string };
  };
  assert.equal(response.status, 404);
  assert.deepEqual(body.error, { code: "NOT_FOUND", message: "Route not found" });
});

test("known demo paths reject unsupported methods with their allowed methods", async (t) => {
  const server = await startLocalDemoServer({ port: 0 });
  t.after(() => server.close());

  const simulation = await fetch(`${server.origin}/api/v1/simulation`, { method: "PUT" });
  const simulationBody = await simulation.json() as {
    error: { code: string; message: string };
  };
  assert.equal(simulation.status, 405);
  assert.equal(simulation.headers.get("allow"), "GET, POST");
  assert.deepEqual(simulationBody.error, {
    code: "METHOD_NOT_ALLOWED",
    message: "Method not allowed",
  });

  const health = await fetch(`${server.origin}/healthz`, { method: "POST" });
  const healthBody = await health.json() as {
    error: { code: string; message: string };
  };
  assert.equal(health.status, 405);
  assert.equal(health.headers.get("allow"), "GET");
  assert.deepEqual(healthBody.error, {
    code: "METHOD_NOT_ALLOWED",
    message: "Method not allowed",
  });
});

test("request logs exclude headers and bodies", async (t) => {
  const entries: DemoRequestLog[] = [];
  const server = await startLocalDemoServer({ port: 0, logger: (entry) => entries.push(entry) });
  t.after(() => server.close());

  const bearerMarker = "Bearer log-redaction-header-marker-7a6b";
  const bodyMarker = "log-redaction-body-marker-3f2d";

  await fetch(`${server.origin}/api/v1/unknown`, {
    method: "POST",
    headers: { authorization: bearerMarker },
    body: JSON.stringify({ token: bodyMarker }),
  });

  assert.equal(entries.length, 1);
  assert.deepEqual(Object.keys(entries[0]!).sort(), [
    "errorCode",
    "method",
    "path",
    "requestId",
    "status",
  ]);
  assert.equal(entries[0]?.method, "POST");
  assert.equal(entries[0]?.path, "/api/v1/unknown");
  assert.equal(entries[0]?.status, 404);
  assert.equal(entries[0]?.errorCode, "NOT_FOUND");
  assert.match(entries[0]?.requestId ?? "", /^[0-9a-f-]{36}$/i);
  const serialized = JSON.stringify(entries);
  assert.equal(serialized.includes(bearerMarker), false);
  assert.equal(serialized.includes(bodyMarker), false);
});

test("request bodies larger than 1 MiB receive a typed rejection", async (t) => {
  const server = await startLocalDemoServer({ port: 0 });
  t.after(() => server.close());

  const response = await fetch(`${server.origin}/api/v1/simulation`, {
    method: "POST",
    body: "x".repeat(1024 * 1024 + 1),
  });
  const body = await response.json() as { error: { code: string } };

  assert.equal(response.status, 413);
  assert.equal(body.error.code, "PAYLOAD_TOO_LARGE");
});

test("occupied ports reject startup and closing releases the port", async (t) => {
  const first = await startLocalDemoServer({ port: 0 });
  t.after(() => first.close());

  await assert.rejects(
    startLocalDemoServer({ port: first.port }),
    (error: NodeJS.ErrnoException) => error.code === "EADDRINUSE",
  );

  await first.close();
  const rebound = await startLocalDemoServer({ port: first.port });
  t.after(() => rebound.close());
  assert.equal(rebound.port, first.port);
  await rebound.close();
});
