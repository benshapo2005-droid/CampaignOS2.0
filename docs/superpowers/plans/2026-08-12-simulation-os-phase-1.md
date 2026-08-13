# Simulation OS Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a durable, scenario-agnostic Simulation OS vertical slice from the attached package.

**Architecture:** Scenario Packs remain versioned data consumed by a generic registry. A deterministic kernel owns action validation, idempotency, state versions, the canonical event log, clock, queue, dependencies, projections, and migrations; D1 and R2 sit behind server-only adapters. A central AI orchestrator exposes four logical roles and falls back to clearly labeled deterministic proposals when hosted model inference is unavailable.

**Tech Stack:** Vinext/React 19, TypeScript, Cloudflare D1, Cloudflare R2, Drizzle migrations, Node test runner, Sites hosting.

## Global Constraints

- Engine schema version starts at `1`; every campaign also records Scenario Pack and state versions plus migration history.
- Core files contain no Navy JAG, congressional, or diplomatic special-case behavior.
- Consequential actions follow Inspect → Prepare → Commit → Propagate and require an idempotency key plus expected state version.
- Timeline and activity views are projections of one canonical event log.
- Hidden GM state never enters browser HTML, player APIs, or ordinary exports.
- AI output remains a draft, proposal, observation, or validated scene response until the commit path accepts it.
- Background processing degrades to a durable scheduled queue with catch-up on campaign open and time advance.

---

### Task 1: Deterministic kernel and migration registry

**Files:**
- Create: `src/kernel/*`, `src/scenario/*`, `src/migrations/*`, `tests/kernel.test.ts`

- [ ] Write failing contract tests for pack generality, exact idempotent replay, changed-payload rejection, stale-state conflicts, one-event commits, scheduler de-duplication, catch-up, and export/import migration.
- [ ] Implement the smallest scenario-neutral types, registries, actions, projections, scheduler, and migrations that pass those tests.
- [ ] Run `npm run test:unit` and keep the public contracts stable.

### Task 2: Durable server adapters and API

**Files:**
- Create: `src/adapters/*`, `src/ai/*`, `src/services/*`, `app/api/simulation/route.ts`, `db/schema.ts`
- Modify: `.openai/hosting.json`, `package.json`

- [ ] Define D1 campaign and protected GM-state tables and generate the initial migration.
- [ ] Implement authenticated list/create/load/import/export/commit and AI-proposal operations through one server facade.
- [ ] Enforce ownership, conditional state-version writes, server-only GM storage, and catch-up-on-load.
- [ ] Preserve R2 and AI adapter contracts even where the Phase 1 UI does not yet exercise every method.

### Task 3: Responsive operating portal

**Files:**
- Create: `app/components/SimulationApp.tsx`
- Modify: `app/page.tsx`, `app/layout.tsx`, `app/globals.css`

- [ ] Build the start screen, campaign list, Scenario Library, settings, wizard, and import/export controls.
- [ ] Build the pack-driven shell and working Home, Inbox, Work, Matters/Projects, People, Calendar, Files, Timeline, Director, World/Knowledge renderers.
- [ ] Implement reversible preparation, explicit commit confirmation, Open Action, clock advance/catch-up, and one complete live-scene flow.
- [ ] Add a separate Developer Mode with versions, canonical events, queue, dependencies, receipts, migrations, validation failures, and honest capability limits.
- [ ] Verify keyboard, touch, desktop, and mobile behavior in the agent preview.

### Task 4: Release verification and checkpoint

**Files:**
- Modify: `tests/rendered-html.test.mjs`, `docs/architecture-decisions.md`, `CHANGELOG.md`

- [ ] Run unit tests, migration generation, lint, production build, and rendered-worker tests.
- [ ] Exercise create, refresh/resume, idempotent retry, export/import, live scene, and developer diagnostics in the agent preview.
- [ ] Create a private production checkpoint and verify its terminal deployment status.

