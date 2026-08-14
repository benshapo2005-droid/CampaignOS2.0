# Local Authoritative Godot Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an unsigned Windows Godot demo that runs against a loopback-only, memory-backed authoritative TypeScript service and resets to a deterministic Navy JAG seed whenever it closes.

**Architecture:** Extract the injectable v1 simulation handler from its production Next/D1/R2 composition root, then compose it in a Node loopback server with a fixed local actor, `MemoryPersistenceAdapter`, `CatchUpClockSchedulerAdapter`, and the existing deterministic AI orchestration. A Godot `local_demo` export feature exposes a demo-only sign-in path while the ordinary Windows export retains Cloudflare Access and cannot enable the bypass through configuration.

**Tech Stack:** Node.js 22.13.0, TypeScript 5.9.3, Node `http` and `node:test`, Godot 4.7.1 Standard, typed GDScript, PowerShell, GitHub Actions.

## Global Constraints

- Implement only after PR #6 head `f25d015a6e106a92316adc76faf4f85399a5dc0e` is human-reviewed, exact-head squash-merged, and the resulting protected-`main` workflow passes.
- Bind the shipped demo server only to `127.0.0.1:8788`; an ephemeral port is allowed only through the test constructor.
- Use the real `/api/v1/simulation` envelope, DTO, preparation, concurrency, idempotency, clock, and projection boundaries.
- Keep all committed demo state in memory and recreate the exact Navy JAG seed on every server start.
- Reuse the existing deterministic AI orchestration; make no external AI or other outbound network call.
- Expose demo authentication only when Godot reports the compile-time `local_demo` custom feature.
- Keep the production Cloudflare Access path unchanged and authoritative; no environment variable may enable demo authentication.
- Keep React frozen and present.
- Add no dependency, deployment job, uploaded artifact, release, installer, signing, persistent credential, or local save format.
- Do not access or mutate Sites project `appgprj_6a7c97cf96148191a1b671006efe9e35`, Cloudflare Access, D1/R2, staging, or production.
- Preserve the immutable `baseline/sites-v3-d4770f0` verification and every existing CI gate.

## Planned File Structure

- `src/application/simulation-http-handler.ts` — infrastructure-neutral `/api/v1/simulation` handler factory.
- `app/api/v1/simulation/route.ts` — production-only Cloudflare Access + D1/R2 composition.
- `fixtures/local-demo/navy-jag.json` — versioned deterministic create command and fixed campaign identity.
- `tools/local-demo/composition.ts` — fixed actor and memory-only authoritative service composition.
- `tools/local-demo/http-server.ts` — loopback HTTP adapter, health endpoint, routing, and sanitized request log.
- `tools/local-demo/cli.ts` — fixed-port process entry point and signal shutdown.
- `clients/godot/scripts/build/local_demo_mode.gd` — compile-feature gate with a pure test seam.
- `scripts/local-demo/Build-SimulationOSDemo.ps1` — pinned local Windows export builder.
- `scripts/local-demo/Start-SimulationOSDemo.ps1` — backend readiness, Godot launch, and cleanup supervisor.
- `scripts/local-demo/Start-SimulationOSDemo.cmd` — double-clickable PowerShell wrapper.
- `docs/local-demo.md` — owner-facing local build, launch, reset, and troubleshooting instructions.
- `tests/local-demo-*.test.ts` and `tests/local-demo-*.test.mjs` — server, acceptance, boundary, and launcher contracts.

---

### Task 0: Merge Gate and Isolated Execution Branch

**Files:**
- Verify only: PR #6, protected `main`, `.github/workflows/baseline-ci.yml`
- Rebase local documentation branch: `agent/local-demo-design`

**Interfaces:**
- Consumes: PR #6 exact head `f25d015a6e106a92316adc76faf4f85399a5dc0e`
- Produces: clean `agent/local-authoritative-demo` based on the post-merge `origin/main`, containing only the approved specification and this plan beyond `main`

- [ ] **Step 1: Verify the immutable merge preconditions**

Run:

```powershell
gh pr view 6 --repo benshapo2005-droid/CampaignOS2.0 --json state,isDraft,headRefOid,mergeStateStatus,statusCheckRollup
git fetch origin main --tags
git rev-parse refs/tags/baseline/sites-v3-d4770f0^{}
```

Expected: PR state `OPEN`, `isDraft` false, head exactly `f25d015a6e106a92316adc76faf4f85399a5dc0e`, all required checks successful, merge state clean, and the baseline tag peeling to `9f50bb68ae37ad0117022b844792b7bc121c9eb7`. Stop on any drift.

- [ ] **Step 2: Squash-merge only after explicit merge authorization**

Run:

```powershell
gh api --method PUT repos/benshapo2005-droid/CampaignOS2.0/pulls/6/merge -f merge_method=squash -f sha=f25d015a6e106a92316adc76faf4f85399a5dc0e -f commit_title="feat: add native parity scenes and dependencies (#6)"
```

Expected: GitHub returns `merged: true`. This step is forbidden without a fresh explicit user instruction to merge.

- [ ] **Step 3: Wait for and verify the post-merge main workflow**

Run:

```powershell
git fetch origin main
$mainSha = git rev-parse origin/main
gh run list --repo benshapo2005-droid/CampaignOS2.0 --branch main --commit $mainSha --workflow "Baseline CI" --limit 1
gh run watch --repo benshapo2005-droid/CampaignOS2.0 $(gh run list --repo benshapo2005-droid/CampaignOS2.0 --branch main --commit $mainSha --workflow "Baseline CI" --limit 1 --json databaseId --jq '.[0].databaseId') --exit-status
```

Expected: the workflow for the exact new `main` SHA completes successfully and contains no deployment job.

- [ ] **Step 4: Rebase the unpushed documentation branch onto the new main**

Run from the `campaignos-local-demo-design` worktree:

```powershell
git status --short
git rebase --onto origin/main f25d015a6e106a92316adc76faf4f85399a5dc0e agent/local-demo-design
git branch -m agent/local-authoritative-demo
git diff --check origin/main...HEAD
git diff --name-only origin/main...HEAD
```

Expected: clean status before rebase; exactly the approved specification and this implementation plan differ from `origin/main` after rebase.

---

### Task 1: Extract the Infrastructure-Neutral v1 Handler

**Files:**
- Create: `src/application/simulation-http-handler.ts`
- Modify: `app/api/v1/simulation/route.ts`
- Modify: `tests/api-v1-contract.test.ts`

**Interfaces:**
- Consumes: `SimulationApplicationService`, `AuthenticatedActor`, `parseSimulationCommand`, and v1 envelope helpers
- Produces: `createV1SimulationRouteHandlers(service, authenticate, requestIdFactory?)` returning `{ GET(request), POST(request) }`

- [ ] **Step 1: Point the contract test at the neutral module and verify red**

Change the import in `tests/api-v1-contract.test.ts` to:

```ts
import { createV1SimulationRouteHandlers } from "../src/application/simulation-http-handler.ts";
```

Run:

```powershell
node --test --experimental-strip-types tests/api-v1-contract.test.ts
```

Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `simulation-http-handler.ts`.

- [ ] **Step 2: Move the factory without changing behavior**

Create `src/application/simulation-http-handler.ts` with the existing factory logic and these public types:

```ts
import type { AuthenticatedActor } from "../adapters/authentication.ts";
import { parseSimulationCommand } from "./http.ts";
import { API_VERSION, v1ErrorResponse, v1SuccessResponse } from "./http-v1.ts";
import type { SimulationApplicationService } from "./simulation-service.ts";

export type SimulationAuthenticator =
  (request: Request) => AuthenticatedActor | Promise<AuthenticatedActor>;
export type RequestIdFactory = () => string;

export function createV1SimulationRouteHandlers(
  service: SimulationApplicationService,
  authenticate: SimulationAuthenticator,
  requestIdFactory: RequestIdFactory = () => crypto.randomUUID(),
) {
  return {
    async GET(request: Request): Promise<Response> {
      return handleGet(service, authenticate, requestIdFactory, request);
    },
    async POST(request: Request): Promise<Response> {
      return handlePost(service, authenticate, requestIdFactory, request);
    },
  };
}

export { API_VERSION };
```

Move `nativeBootstrap`, `isPrepareOperation`, `requiredString`, and the current GET/POST switch into this file unchanged. Do not import D1, R2, or the clock scheduler here.

Reduce `app/api/v1/simulation/route.ts` to the production composition root:

```ts
import { CatchUpClockSchedulerAdapter } from "../../../../src/adapters/clock-scheduler.ts";
import { authenticateCloudflareAccess } from "../../../../src/adapters/cloudflare-access-authentication.ts";
import { R2FileStorageAdapter } from "../../../../src/adapters/file-storage.ts";
import { D1PersistenceAdapter } from "../../../../src/adapters/persistence.ts";
import {
  API_VERSION,
  createV1SimulationRouteHandlers,
} from "../../../../src/application/simulation-http-handler.ts";
import { DefaultSimulationApplicationService } from "../../../../src/application/simulation-service.ts";

export const dynamic = "force-dynamic";
export { API_VERSION };

const handlers = createV1SimulationRouteHandlers(
  new DefaultSimulationApplicationService({
    persistence: new D1PersistenceAdapter(),
    scheduler: new CatchUpClockSchedulerAdapter(),
    fileStorage: new R2FileStorageAdapter(),
  }),
  authenticateCloudflareAccess,
);

export const GET = handlers.GET;
export const POST = handlers.POST;
```

- [ ] **Step 3: Verify the contract and type boundary**

Run:

```powershell
node --test --experimental-strip-types tests/api-v1-contract.test.ts
npx tsc --noEmit
rg -n "D1PersistenceAdapter|R2FileStorageAdapter" src/application/simulation-http-handler.ts
```

Expected: all v1 contract tests pass, typecheck passes, and `rg` returns no matches.

- [ ] **Step 4: Commit the neutral handler extraction**

```powershell
git add src/application/simulation-http-handler.ts app/api/v1/simulation/route.ts tests/api-v1-contract.test.ts
git commit -m "refactor: isolate simulation v1 handler factory"
```

---

### Task 2: Deterministic Memory-Only Demo Composition

**Files:**
- Create: `fixtures/local-demo/navy-jag.json`
- Create: `tools/local-demo/composition.ts`
- Create: `tests/local-demo-composition.test.ts`
- Modify: `src/application/simulation-service.ts`

**Interfaces:**
- Consumes: neutral handler factory from Task 1, `MemoryPersistenceAdapter`, `CatchUpClockSchedulerAdapter`, and `orchestrateAI`
- Produces: `LOCAL_DEMO_ACTOR`, `LOCAL_DEMO_CAMPAIGN_ID`, and `createLocalDemoComposition(): Promise<{ actor; service; campaignId }>`

- [ ] **Step 1: Write failing determinism and isolation tests**

Create `tests/local-demo-composition.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";

import {
  LOCAL_DEMO_ACTOR,
  LOCAL_DEMO_CAMPAIGN_ID,
  createLocalDemoComposition,
} from "../tools/local-demo/composition.ts";

test("local demo creates the same role-safe Navy JAG seed every launch", async () => {
  const first = await createLocalDemoComposition();
  const second = await createLocalDemoComposition();
  const firstCampaign = await first.service.openCampaign(first.actor, first.campaignId);
  const secondCampaign = await second.service.openCampaign(second.actor, second.campaignId);

  assert.equal(first.campaignId, LOCAL_DEMO_CAMPAIGN_ID);
  assert.equal(second.campaignId, LOCAL_DEMO_CAMPAIGN_ID);
  assert.deepEqual(firstCampaign, secondCampaign);
  assert.equal(firstCampaign.scenarioPackId, "navy-jag-career");
  assert.equal(firstCampaign.scenarioPackVersion, "0.1.0");
  assert.equal("hiddenGMState" in firstCampaign, false);
});

test("local demo uses a fixed local-preview identity", async () => {
  const composition = await createLocalDemoComposition();
  const bootstrap = await composition.service.listCampaigns(LOCAL_DEMO_ACTOR);
  assert.equal(bootstrap.actor.source, "local_preview");
  assert.equal(bootstrap.campaigns.length, 1);
  assert.equal(bootstrap.campaigns[0]?.id, LOCAL_DEMO_CAMPAIGN_ID);
});
```

Run:

```powershell
node --test --experimental-strip-types tests/local-demo-composition.test.ts
```

Expected: FAIL because `tools/local-demo/composition.ts` does not exist.

- [ ] **Step 2: Inject campaign identity generation into the service**

Extend `ServiceDependencies` and the service constructor in `src/application/simulation-service.ts`:

```ts
type ServiceDependencies = {
  persistence: PersistenceAdapter;
  scheduler: ClockSchedulerAdapter;
  fileStorage?: FileStorageAdapter;
  aiOrchestrator?: (request: AIRequest) => Promise<AIProposal>;
  campaignIdFactory?: () => string;
};

private readonly campaignIdFactory: () => string;

this.campaignIdFactory = dependencies.campaignIdFactory ?? newCampaignId;
```

In `createCampaign`, replace `campaignId: newCampaignId()` with:

```ts
campaignId: this.campaignIdFactory(),
```

Leave import collision IDs on their existing behavior because import is outside this demo slice.

- [ ] **Step 3: Add the versioned seed command**

Create `fixtures/local-demo/navy-jag.json`:

```json
{
  "fixtureVersion": 1,
  "campaignId": "cmp-local-demo-navy-jag",
  "create": {
    "packId": "navy-jag-career",
    "roleId": "junior-jag",
    "displayName": "Alex Morgan",
    "pronouns": "they/them",
    "startAt": "2030-09-06T11:21:00.000Z",
    "title": "Navy JAG Local Demo",
    "location": "Regional Legal Service Office",
    "briefing": "Review the assigned matter, coordinate dependencies, and prepare authoritative follow-through."
  }
}
```

- [ ] **Step 4: Compose only local dependencies and seed through the service**

Create `tools/local-demo/composition.ts`:

```ts
import seed from "../../fixtures/local-demo/navy-jag.json" with { type: "json" };
import type { AuthenticatedActor } from "../../src/adapters/authentication.ts";
import { CatchUpClockSchedulerAdapter } from "../../src/adapters/clock-scheduler.ts";
import { MemoryPersistenceAdapter } from "../../src/adapters/memory-persistence.ts";
import { orchestrateAI } from "../../src/ai/orchestrator.ts";
import { DefaultSimulationApplicationService } from "../../src/application/simulation-service.ts";

export const LOCAL_DEMO_CAMPAIGN_ID = seed.campaignId;
export const LOCAL_DEMO_ACTOR: AuthenticatedActor = {
  id: "local-demo-owner",
  email: "local-demo@simulation-os.invalid",
  displayName: "Local Demo Operator",
  source: "local_preview",
  platformAccountId: null,
  identityEvidence: [{
    kind: "local_preview",
    value: "local-demo-owner",
    source: "local_preview",
  }],
};

export async function createLocalDemoComposition() {
  if (seed.fixtureVersion !== 1) throw new Error("Unsupported local demo fixture version");
  const persistence = new MemoryPersistenceAdapter({ ownerIdFactory: () => "owner-local-demo" });
  const service = new DefaultSimulationApplicationService({
    persistence,
    scheduler: new CatchUpClockSchedulerAdapter(),
    aiOrchestrator: orchestrateAI,
    campaignIdFactory: () => LOCAL_DEMO_CAMPAIGN_ID,
  });
  const campaign = await service.createCampaign(LOCAL_DEMO_ACTOR, seed.create);
  return { actor: LOCAL_DEMO_ACTOR, service, campaignId: campaign.campaignId };
}
```

- [ ] **Step 5: Run focused and full service tests**

Run:

```powershell
node --test --experimental-strip-types tests/local-demo-composition.test.ts tests/application-service.test.ts
npx tsc --noEmit
```

Expected: both suites and typecheck pass; two fresh compositions return deeply equal role-safe projections.

- [ ] **Step 6: Commit deterministic composition**

```powershell
git add fixtures/local-demo/navy-jag.json tools/local-demo/composition.ts tests/local-demo-composition.test.ts src/application/simulation-service.ts
git commit -m "feat: compose deterministic local demo authority"
```

---

### Task 3: Loopback HTTP Server and Process Lifecycle

**Files:**
- Create: `tools/local-demo/http-server.ts`
- Create: `tools/local-demo/cli.ts`
- Create: `tests/local-demo-server.test.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: `createLocalDemoComposition()` and `createV1SimulationRouteHandlers()`
- Produces: `startLocalDemoServer(options?): Promise<LocalDemoServer>` where `LocalDemoServer` exposes `host`, `port`, `origin`, `campaignId`, and `close()`

- [ ] **Step 1: Write failing health, routing, and shutdown tests**

Create `tests/local-demo-server.test.ts` with:

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { startLocalDemoServer } from "../tools/local-demo/http-server.ts";

test("demo server binds loopback, serves health, and routes v1 bootstrap", async (t) => {
  const server = await startLocalDemoServer({ port: 0 });
  t.after(() => server.close());

  assert.equal(server.host, "127.0.0.1");
  const health = await fetch(`${server.origin}/healthz`).then((response) => response.json());
  assert.deepEqual(health, { status: "ok", mode: "local_demo" });

  const response = await fetch(`${server.origin}/api/v1/simulation`, {
    headers: { authorization: "Bearer ignored-local-demo-token" },
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.apiVersion, "1");
  assert.equal(body.data.campaigns[0].id, server.campaignId);
});

test("unsupported demo routes return a typed not-found envelope", async (t) => {
  const server = await startLocalDemoServer({ port: 0 });
  t.after(() => server.close());
  const response = await fetch(`${server.origin}/api/v1/unknown`);
  const body = await response.json();
  assert.equal(response.status, 404);
  assert.deepEqual(body.error, { code: "NOT_FOUND", message: "Route not found" });
});
```

Run:

```powershell
node --test --experimental-strip-types tests/local-demo-server.test.ts
```

Expected: FAIL because `startLocalDemoServer` is missing.

- [ ] **Step 2: Implement the bounded HTTP adapter**

Create `tools/local-demo/http-server.ts` with these exact public types:

```ts
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { once } from "node:events";
import { createV1SimulationRouteHandlers } from "../../src/application/simulation-http-handler.ts";
import { createLocalDemoComposition } from "./composition.ts";

export type DemoRequestLog = {
  requestId: string;
  method: string;
  path: string;
  status: number;
  errorCode?: string;
};
export type DemoLogger = (entry: DemoRequestLog) => void;
export type LocalDemoServerOptions = { port?: number; logger?: DemoLogger };
export type LocalDemoServer = {
  host: "127.0.0.1";
  port: number;
  origin: string;
  campaignId: string;
  close(): Promise<void>;
};
```

Implement `startLocalDemoServer` so it always calls `server.listen(port, "127.0.0.1")`, buffers request bodies with a 1 MiB limit, converts them to a standard `Request`, and delegates only exact `/api/v1/simulation` paths. Use `port: 0` only when supplied by tests. Return health before accepting the server as ready.

Use this response writer shape so headers and status are preserved:

```ts
async function writeWebResponse(target: ServerResponse, response: Response) {
  target.statusCode = response.status;
  response.headers.forEach((value, name) => target.setHeader(name, value));
  target.end(Buffer.from(await response.arrayBuffer()));
}
```

The logger receives only `DemoRequestLog`; never pass request headers or bodies to it.

- [ ] **Step 3: Add the fixed-port CLI and package script**

Create `tools/local-demo/cli.ts`:

```ts
import { startLocalDemoServer } from "./http-server.ts";

const server = await startLocalDemoServer({
  port: 8788,
  logger: (entry) => process.stdout.write(`${JSON.stringify(entry)}\n`),
});
process.stdout.write(`${JSON.stringify({ event: "ready", origin: server.origin })}\n`);

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await server.close();
  process.exit(0);
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
```

Add to `package.json`:

```json
"demo:server": "node --experimental-strip-types tools/local-demo/cli.ts"
```

- [ ] **Step 4: Verify server lifecycle and occupied-port failure**

Extend `tests/local-demo-server.test.ts` to start a second server on the first server's port and assert rejection with `EADDRINUSE`, then verify the port can be rebound after `close()`.

Run:

```powershell
node --test --experimental-strip-types tests/local-demo-server.test.ts
npx tsc --noEmit
```

Expected: health, v1 routing, typed 404, occupied-port rejection, clean shutdown, and typecheck all pass.

- [ ] **Step 5: Commit the loopback server**

```powershell
git add tools/local-demo/http-server.ts tools/local-demo/cli.ts tests/local-demo-server.test.ts package.json
git commit -m "feat: add loopback authoritative demo server"
```

---

### Task 4: HTTP Acceptance, Reset, Retry, and Boundary Proofs

**Files:**
- Create: `tests/local-demo-acceptance.test.ts`
- Create: `tests/local-demo-boundary.test.mjs`
- Modify: `tools/local-demo/http-server.ts`

**Interfaces:**
- Consumes: `startLocalDemoServer({ port: 0, logger })`
- Produces: end-to-end proof of the real Navy JAG `/api/v1` loop and structural proof that the demo composition cannot reach production adapters

- [ ] **Step 1: Add an HTTP request helper and full Navy JAG journey**

Create `tests/local-demo-acceptance.test.ts` with helpers:

```ts
async function get(origin: string, path: string) {
  const response = await fetch(origin + path, { headers: { authorization: "Bearer local-demo" } });
  return { response, body: await response.json() };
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
  return { response, body: await response.json() };
}
```

The test must perform these exact authoritative actions, using each returned campaign `stateVersion` for the next mutation:

```ts
await post(origin, {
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
await post(origin, {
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
await post(origin, {
  operation: "commit",
  campaignId,
  request: {
    actionId: "core.scene_turn",
    expectedVersion,
    idempotencyKey: "demo-scene-turn-1",
    confirmed: false,
    payload: { playerText: "What do you need next?" },
  },
});
await post(origin, {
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
```

Continue with these exact requests, replacing `expectedVersion` after every successful response and reading `dependencyId` from the returned `campaign.dependencySummaries`:

```ts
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
const dependencyId = requested.body.data.campaign.dependencySummaries
  .find((item: { title: string }) => item.title === "Supervisor approval").id;

await post(origin, {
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

await post(origin, {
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

await post(origin, {
  operation: "advance",
  campaignId,
  expectedVersion,
  minutes: 60,
  idempotencyKey: "demo-clock-advance-1",
});
```

Assert that bootstrap pack IDs are exactly `navy-jag-career`, `congressional-office`, `diplomatic-crisis`, and `custom-sandbox`; the operating brief has only player-document fields; the NPC reply is deterministic; the first dependency is cancelled once; the `External status response` dependency becomes resolved and creates exactly one response message during catch-up; and the final reload deeply equals the campaign in the last commit response.

- [ ] **Step 2: Prove exact replay, stale conflict, and process reset**

In the same test file:

- send the identical `demo-scene-turn-1` request twice and assert the second response has `replayed: true`, the same receipt, and no second transcript pair;
- send a changed payload with the same idempotency key and assert `IDEMPOTENCY_CONFLICT`;
- send a new mutation with an old version and assert `STATE_CONFLICT` with `latestVersion`;
- close the server, start a fresh server, and assert campaign version `0`, the original clock, no active scene, and no records created by the prior process.

Run:

```powershell
node --test --experimental-strip-types tests/local-demo-acceptance.test.ts
```

Expected: FAIL until any HTTP adapter gaps are corrected, then PASS with all mutations traveling through fetch and the v1 envelope.

- [ ] **Step 3: Add structural isolation and log-redaction contracts**

Create `tests/local-demo-boundary.test.mjs`:

```js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("local demo composition imports no live adapters or provider clients", async () => {
  const files = await Promise.all([
    readFile("tools/local-demo/composition.ts", "utf8"),
    readFile("tools/local-demo/http-server.ts", "utf8"),
    readFile("src/application/simulation-http-handler.ts", "utf8"),
  ]).then((parts) => parts.join("\n"));
  assert.doesNotMatch(files, /D1PersistenceAdapter|R2FileStorageAdapter|authenticateCloudflareAccess|OpenAI/);
  assert.match(files, /127\.0\.0\.1/);
});
```

Add a runtime logger assertion to `tests/local-demo-server.test.ts`: send a bearer token and a unique body secret, serialize the captured `DemoRequestLog[]`, and assert neither marker occurs while method, path, request ID, status, and error code remain available.

- [ ] **Step 4: Run all backend and boundary tests**

Run:

```powershell
node --test --experimental-strip-types tests/local-demo-composition.test.ts tests/local-demo-server.test.ts tests/local-demo-acceptance.test.ts
node --test tests/local-demo-boundary.test.mjs
npm run lint
npm run typecheck
```

Expected: every focused suite, lint, and typecheck passes with no outbound service configuration.

- [ ] **Step 5: Commit acceptance and boundary proof**

```powershell
git add tests/local-demo-acceptance.test.ts tests/local-demo-boundary.test.mjs tests/local-demo-server.test.ts tools/local-demo/http-server.ts
git commit -m "test: prove local authoritative demo boundaries"
```

---

### Task 5: Compile-Feature-Gated Godot Demo Entry

**Files:**
- Create: `clients/godot/scripts/build/local_demo_mode.gd`
- Modify: `clients/godot/scripts/auth/oauth_session.gd`
- Modify: `clients/godot/scripts/ui/sign_in.gd`
- Modify: `clients/godot/scripts/ui/main.gd`
- Modify: `clients/godot/scenes/sign_in.tscn`
- Modify: `clients/godot/tests/run_tests.gd`

**Interfaces:**
- Consumes: existing `SimulationOAuthSession`, `SimulationApiClient`, and sign-in state
- Produces: `LocalDemoMode.runtime_enabled()`, `SignInView.local_demo_requested`, and demo-only activation without changing OAuth discovery

- [ ] **Step 1: Add failing native tests for the feature gate and session**

Add to `clients/godot/tests/run_tests.gd`:

```gdscript
const LocalDemoMode = preload("res://scripts/build/local_demo_mode.gd")

func _test_local_demo_gate_is_compile_feature_only() -> void:
	_expect(LocalDemoMode.enabled_for_features(PackedStringArray(["local_demo"])), "local demo feature enables demo entry")
	_expect(not LocalDemoMode.enabled_for_features(PackedStringArray(["windows", "release"])), "ordinary Windows features do not enable demo entry")

func _test_local_demo_session_is_memory_only_and_expiring() -> void:
	var session := SimulationOAuthSession.new()
	session.install_local_demo_token()
	_expect(session.has_valid_token(), "local demo installs an in-memory session token")
	_expect("Bearer local-demo" in session.authorization_header(), "local demo uses an unmistakable non-secret token")
	session.clear()
	_expect(not session.has_valid_token(), "local demo token clears with the session")
```

Call both tests from `_initialize()` and update the printed test count.

Run the existing headless Godot test command. Expected: script parse failure because `local_demo_mode.gd` and `install_local_demo_token()` do not exist.

- [ ] **Step 2: Implement the build-mode gate and memory-only token**

Create `clients/godot/scripts/build/local_demo_mode.gd`:

```gdscript
class_name LocalDemoMode
extends RefCounted

static func enabled_for_features(features: PackedStringArray) -> bool:
	return features.has("local_demo")

static func runtime_enabled() -> bool:
	return OS.has_feature("local_demo")
```

Add to `SimulationOAuthSession`:

```gdscript
func install_local_demo_token() -> void:
	install_token("local-demo", 24 * 60 * 60)
```

This token is not trusted: production routes still require a valid Cloudflare Access JWT, while the local composition ignores the client bearer value and injects its fixed actor.

- [ ] **Step 3: Add and gate the local-demo button**

Add `signal local_demo_requested()` and `@onready var local_demo_button: Button = %LocalDemoButton` to `sign_in.gd`. Add:

```gdscript
func configure(local_demo_enabled: bool) -> void:
	local_demo_button.visible = local_demo_enabled
	local_demo_button.disabled = not local_demo_enabled

func _ready() -> void:
	sign_in_button.pressed.connect(func() -> void: sign_in_requested.emit())
	local_demo_button.pressed.connect(func() -> void: local_demo_requested.emit())
	sign_in_button.grab_focus()
```

Add `%LocalDemoButton` to `sign_in.tscn` with text `Start Local Demo`, a minimum height of `52`, and default `visible=false`.

In `main.gd`, configure and connect it only through the compile feature:

```gdscript
var local_demo_enabled := LocalDemoMode.runtime_enabled()
sign_in.configure(local_demo_enabled)
sign_in.local_demo_requested.connect(_start_local_demo)

func _start_local_demo() -> void:
	if not LocalDemoMode.runtime_enabled():
		sign_in.show_error("Local demo is not available in this build.")
		return
	oauth.session.install_local_demo_token()
	_on_signed_in()
```

Do not read an environment variable to decide whether demo mode is enabled.

- [ ] **Step 4: Test UI configuration without faking production runtime features**

In `run_tests.gd`, instantiate `res://scenes/sign_in.tscn`, call `configure(false)` and `configure(true)`, and assert `%LocalDemoButton.visible` and `.disabled` track the explicit input. Do not alter `OS.has_feature` in tests.

Run:

```powershell
& $env:GODOT_4_7_1 --headless --editor --quit-after 1 --path clients/godot
& $env:GODOT_4_7_1 --headless --path clients/godot --script res://tests/run_tests.gd
```

Expected: Godot import and all native tests pass; the ordinary editor run reports no `local_demo` runtime feature.

- [ ] **Step 5: Commit the demo-only Godot entry**

```powershell
git add clients/godot/scripts/build/local_demo_mode.gd clients/godot/scripts/auth/oauth_session.gd clients/godot/scripts/ui/sign_in.gd clients/godot/scripts/ui/main.gd clients/godot/scenes/sign_in.tscn clients/godot/tests/run_tests.gd
git commit -m "feat: gate local demo entry in Godot"
```

---

### Task 6: Deterministic Local-Demo Export and Non-Deploying CI

**Files:**
- Modify: `clients/godot/export_presets.cfg`
- Modify: `scripts/verify-godot-project.mjs`
- Modify: `.github/workflows/baseline-ci.yml`
- Create: `tests/local-demo-export-contract.test.mjs`

**Interfaces:**
- Consumes: `local_demo` Godot compile feature from Task 5
- Produces: export preset `Local Demo Windows Desktop` and deterministic local-demo `.exe`/`.pck` verification

- [ ] **Step 1: Add a failing export-preset contract**

Create `tests/local-demo-export-contract.test.mjs`:

```js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("only the local demo export preset carries the demo feature", async () => {
  const preset = await readFile("clients/godot/export_presets.cfg", "utf8");
  const blocks = preset.split(/\r?\n(?=\[preset\.\d+\])/);
  const standard = blocks.find((block) => block.includes('name="Windows Desktop"'));
  const demo = blocks.find((block) => block.includes('name="Local Demo Windows Desktop"'));
  assert.ok(standard);
  assert.ok(demo);
  assert.match(standard, /custom_features=""/);
  assert.match(demo, /custom_features="local_demo"/);
  assert.match(demo, /application\/product_name="Simulation OS Local Demo"/);
  assert.match(demo, /codesign\/enable=false/);
  assert.match(demo, /ssh_remote_deploy\/enabled=false/);
});
```

Run:

```powershell
node --test tests/local-demo-export-contract.test.mjs
```

Expected: FAIL because the local-demo preset is absent.

- [ ] **Step 2: Add the second Windows preset**

Duplicate the complete existing Windows preset as `[preset.1]`, then set exactly:

```ini
name="Local Demo Windows Desktop"
custom_features="local_demo"
export_path="build/local-demo/SimulationOSLocalDemo.exe"
application/product_name="Simulation OS Local Demo"
application/file_description="Loopback-only reset-on-exit Simulation OS demo"
codesign/enable=false
ssh_remote_deploy/enabled=false
```

Retain x86-64, external `.pck`, no resource modification, and every existing texture/export setting.

- [ ] **Step 3: Extend static verification**

Update `scripts/verify-godot-project.mjs` to parse both preset blocks and assert:

```js
assert.match(standardPreset, /custom_features=""/);
assert.doesNotMatch(standardPreset, /local_demo/);
assert.match(demoPreset, /custom_features="local_demo"/);
assert.match(await read("clients/godot/scripts/ui/main.gd"), /LocalDemoMode\.runtime_enabled\(\)/);
assert.doesNotMatch(await read("clients/godot/scripts/ui/main.gd"), /get_environment\([^\n]*local_demo/i);
```

Retain the existing credential scan and add the new build-mode script to its required-file list.

- [ ] **Step 4: Add deterministic CI export without uploading it**

After the existing deterministic standard export step in `.github/workflows/baseline-ci.yml`, add:

```yaml
      - name: Verify deterministic local-demo Windows export
        run: |
          mkdir -p /tmp/simulation-os-demo-a /tmp/simulation-os-demo-b
          /tmp/godot-4.7.1/Godot_v4.7.1-stable_linux.x86_64 --headless --path clients/godot --export-release "Local Demo Windows Desktop" /tmp/simulation-os-demo-a/SimulationOSLocalDemo.exe
          /tmp/godot-4.7.1/Godot_v4.7.1-stable_linux.x86_64 --headless --path clients/godot --export-release "Local Demo Windows Desktop" /tmp/simulation-os-demo-b/SimulationOSLocalDemo.exe
          test -s /tmp/simulation-os-demo-a/SimulationOSLocalDemo.exe
          file /tmp/simulation-os-demo-a/SimulationOSLocalDemo.exe | grep -q "PE32+ executable"
          cmp /tmp/simulation-os-demo-a/SimulationOSLocalDemo.exe /tmp/simulation-os-demo-b/SimulationOSLocalDemo.exe
          cmp /tmp/simulation-os-demo-a/SimulationOSLocalDemo.pck /tmp/simulation-os-demo-b/SimulationOSLocalDemo.pck
```

Do not add `upload-artifact`, deployment permissions, secrets, or environment configuration.

- [ ] **Step 5: Verify export configuration and both builds locally**

Run:

```powershell
node scripts/verify-godot-project.mjs
node --test tests/local-demo-export-contract.test.mjs
& $env:GODOT_4_7_1 --headless --path clients/godot --export-release "Windows Desktop" "$env:TEMP\simulation-os-standard\SimulationOS.exe"
& $env:GODOT_4_7_1 --headless --path clients/godot --export-release "Local Demo Windows Desktop" "$env:TEMP\simulation-os-demo\SimulationOSLocalDemo.exe"
```

Expected: static checks pass, both exports exist as unsigned PE32+ x86-64 executables, and only the local-demo preset contains the `local_demo` feature.

- [ ] **Step 6: Commit export and CI verification**

```powershell
git add clients/godot/export_presets.cfg scripts/verify-godot-project.mjs .github/workflows/baseline-ci.yml tests/local-demo-export-contract.test.mjs
git commit -m "ci: verify deterministic local demo export"
```

---

### Task 7: Windows Builder, Launcher, and Owner Handoff

**Files:**
- Create: `scripts/local-demo/Build-SimulationOSDemo.ps1`
- Create: `scripts/local-demo/Start-SimulationOSDemo.ps1`
- Create: `scripts/local-demo/Start-SimulationOSDemo.cmd`
- Create: `docs/local-demo.md`
- Create: `tests/local-demo-launcher-contract.test.mjs`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: package script `demo:server` and Godot preset `Local Demo Windows Desktop`
- Produces: ignored `artifacts/local-demo/` bundle and a supervised double-click launch

- [ ] **Step 1: Add failing launcher safety contracts**

Create `tests/local-demo-launcher-contract.test.mjs`:

```js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Windows launcher supervises loopback backend and never deploys", async () => {
  const launcher = await readFile("scripts/local-demo/Start-SimulationOSDemo.ps1", "utf8");
  assert.match(launcher, /127\.0\.0\.1:8788\/healthz/);
  assert.match(launcher, /Start-Process/);
  assert.match(launcher, /-WindowStyle Hidden/);
  assert.match(launcher, /Stop-Process/);
  assert.doesNotMatch(launcher, /wrangler|cloudflare|d1|r2|deploy|publish/i);
});

test("local demo artifacts are ignored", async () => {
  const ignore = await readFile(".gitignore", "utf8");
  assert.match(ignore, /^\/artifacts\/local-demo\/$/m);
});
```

Run:

```powershell
node --test tests/local-demo-launcher-contract.test.mjs
```

Expected: FAIL because the scripts and ignore entry do not exist.

- [ ] **Step 2: Implement the pinned local builder**

`Build-SimulationOSDemo.ps1` must accept an optional `-GodotPath`, otherwise resolve `$env:GODOT_4_7_1`, run `--version`, require output beginning `4.7.1.stable`, create only the resolved repository path `artifacts/local-demo`, and run:

```powershell
& $GodotPath --headless --editor --quit-after 1 --path $godotProject
& $GodotPath --headless --path $godotProject --export-release "Local Demo Windows Desktop" $demoExecutable
```

It must verify nonempty `SimulationOSLocalDemo.exe` and `SimulationOSLocalDemo.pck`, then copy the two start scripts and `docs/local-demo.md` into the bundle. It must not download tools or write outside the repository artifact directory.

- [ ] **Step 3: Implement supervised start and reset-on-exit**

`Start-SimulationOSDemo.ps1` must:

1. resolve the repository root from `$PSScriptRoot`;
2. require Node exactly `22.13.0` using `node -p "process.versions.node"`;
3. require the built demo executable;
4. test TCP port `8788` before startup and fail if occupied;
5. start `node --experimental-strip-types tools/local-demo/cli.ts` with `-PassThru -WindowStyle Hidden`;
6. poll `http://127.0.0.1:8788/healthz` for at most 15 seconds;
7. start the Godot executable with `-PassThru` and wait for it;
8. in `finally`, stop only the exact backend process ID if still running; and
9. return the Godot exit code or a nonzero startup code.

The command wrapper must contain only:

```batch
@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-SimulationOSDemo.ps1"
exit /b %ERRORLEVEL%
```

- [ ] **Step 4: Document the owner workflow and reset boundary**

Create `docs/local-demo.md` with exact prerequisites, build command, double-click path, supported Navy JAG journey, reset-on-exit behavior, port-occupied recovery, unsigned-Windows warning, and these explicit exclusions:

```text
This local demo does not deploy or connect to Sites, Cloudflare Access, D1, R2, staging, production, or an external AI provider. Closing the demo discards all campaign changes. Encrypted local saving is a later, separately reviewed phase.
```

Add `/artifacts/local-demo/` to `.gitignore`.

- [ ] **Step 5: Run launcher contracts and a real Windows smoke launch**

Run:

```powershell
node --test tests/local-demo-launcher-contract.test.mjs
powershell -NoProfile -File scripts/local-demo/Build-SimulationOSDemo.ps1 -GodotPath $env:GODOT_4_7_1
powershell -NoProfile -File scripts/local-demo/Start-SimulationOSDemo.ps1
```

Expected: contracts pass; the build creates only ignored local artifacts; the launcher opens the demo after health succeeds; completing one action works; closing Godot terminates the backend; relaunch shows the original version-0 seed.

- [ ] **Step 6: Commit launcher and documentation**

```powershell
git add scripts/local-demo/Build-SimulationOSDemo.ps1 scripts/local-demo/Start-SimulationOSDemo.ps1 scripts/local-demo/Start-SimulationOSDemo.cmd docs/local-demo.md tests/local-demo-launcher-contract.test.mjs .gitignore
git commit -m "feat: add supervised Windows local demo"
```

---

### Task 8: Complete Verification and Draft PR

**Files:**
- Verify all changed files
- Update: draft PR description through GitHub after the source diff is verified

**Interfaces:**
- Consumes: all prior task commits
- Produces: a clean, reviewed draft PR with local and CI evidence; no merge or deployment

- [ ] **Step 1: Run the full locked repository suite**

Run:

```powershell
npm ci
npm run lint
npm test
node scripts/verify-godot-project.mjs
node scripts/verify-source-manifest.mjs --treeish refs/tags/baseline/sites-v3-d4770f0 --expected-commit 9f50bb68ae37ad0117022b844792b7bc121c9eb7
& $env:GODOT_4_7_1 --headless --editor --quit-after 1 --path clients/godot
& $env:GODOT_4_7_1 --headless --path clients/godot --script res://tests/run_tests.gd
```

Expected: every command exits zero. Record exact test counts and versions; do not reuse earlier results.

- [ ] **Step 2: Verify scope, history, and forbidden changes**

Run:

```powershell
git status --short
git diff --check origin/main...HEAD
git log --oneline --decorate origin/main..HEAD
git diff --name-status origin/main...HEAD
rg -n "wrangler deploy|pages deploy|d1 execute|r2 object|upload-artifact|OPENAI_API_KEY|service[_-]?token|client[_-]?secret" .github tools scripts clients/godot docs package.json
```

Expected: clean worktree, no whitespace errors, intentional task commits only, no deployment/upload commands, no embedded credentials, and no live-resource mutations. Any documentation occurrence must be explanatory rather than executable.

- [ ] **Step 3: Review the exact diff against the approved specification**

Confirm line by line:

- production route still constructs Cloudflare Access/D1/R2 dependencies only in its production composition root;
- demo composition imports memory persistence, deterministic AI, and the catch-up scheduler only;
- server binding is the literal loopback address;
- the normal export lacks `local_demo` and retains Cloudflare Access;
- demo state writes nowhere on disk;
- launcher stops the exact child process and never performs deployment;
- CI creates no uploaded artifact and preserves the check name `Locked baseline and source manifest`;
- the baseline tag still peels to the original verified import merge.

- [ ] **Step 4: Push and open a draft PR**

Run only after verification:

```powershell
git push --set-upstream origin agent/local-authoritative-demo
gh pr create --repo benshapo2005-droid/CampaignOS2.0 --base main --head agent/local-authoritative-demo --draft --title "feat: add local authoritative Godot demo" --body-file docs/local-demo.md
```

Then amend the PR body through GitHub to include the exact base/head SHAs, local command results, deterministic export hashes, reset behavior, boundary scan results, and the statement: `No deployment, production cutover, persistent local save, or React retirement.`

- [ ] **Step 5: Observe CI and stop for human review**

Run:

```powershell
gh pr checks --repo benshapo2005-droid/CampaignOS2.0 --watch
```

Expected: `Locked baseline and source manifest` passes, including both deterministic Windows exports, with no deployment job. Report the draft PR as ready for human local-demo review. Do not merge it.

## Completion Boundary

Completion of this plan means the owner can run and reset an unsigned local Windows demo through the real authoritative API boundary. It does not authorize PR #6 merge without a fresh instruction, the local-demo PR merge, encrypted saves, Cloudflare configuration, D1/R2 provisioning, staging, production, React retirement, signing, release creation, or distribution.
