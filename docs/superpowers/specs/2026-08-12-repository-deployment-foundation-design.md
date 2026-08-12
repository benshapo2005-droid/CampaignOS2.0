# Repository and Deployment Foundation Design

**Date:** 2026-08-12  
**Repository:** `benshapo2005-droid/CampaignOS2.0`  
**Product:** Simulation OS  
**Status:** Approved architecture, pending implementation review gate

## 1. Objective

Make this private GitHub repository the canonical source of truth for Simulation OS while preserving the current working ChatGPT Sites deployment during migration. The system is being optimized for one primary user, low recurring infrastructure cost, continued long-term development, and a scenario-agnostic simulation engine rather than public SaaS scale.

The migration must not recreate or approximate the existing Sites application. The actual current application source must be imported into this repository before the independent deployment is treated as canonical.

## 2. Design principles

1. **GitHub is canonical.** All application code, engine code, Scenario Packs, schemas, migrations, tests, fixtures, and architecture documentation live in this private repository.
2. **Local-first development.** Day-to-day development occurs from a local Git checkout using Codex and an editor/terminal. The repository remote is the durable source of truth.
3. **Single-user deployment, user-agnostic engine.** Production access may be restricted to one owner, but internal ownership and identity boundaries remain explicit so the simulation kernel is never hardcoded around one person.
4. **Scenario-agnostic core.** Domain-specific behavior belongs in Scenario Packs and modules, not in the core simulation kernel.
5. **Low fixed cost.** Prefer infrastructure that can remain inside free usage tiers for a personal deployment. Avoid unnecessary managed services, servers, or multi-tenant infrastructure.
6. **Ports and adapters.** Runtime infrastructure such as D1, R2, AI providers, and authentication must sit behind explicit interfaces so the simulation domain is not coupled to Cloudflare or a single model provider.
7. **Reproducible builds and migrations.** A clean checkout must be able to install, test, build, and apply local database migrations without undocumented manual steps.
8. **No secrets in Git.** Environment-specific credentials and production configuration are injected through secrets/configuration, never committed.

## 3. Target architecture

```text
Local Windows development
        |
        v
Private Git repository (canonical)
        |
        +--> CI: typecheck / lint / tests / build
        |
        +--> Development / staging deployment
        |
        +--> Production deployment
                 |
                 v
           Cloudflare edge
           +-- Access (owner gate)
           +-- Workers / static assets
           +-- D1 persistence
           +-- R2 object storage
                 |
                 v
        Simulation application
        +-- UI/application shell
        +-- application services
        +-- simulation kernel
        +-- module contracts
        +-- Scenario Pack loader
        +-- AI orchestration
        +-- persistence ports
```

ChatGPT Sites remains a temporary working deployment during migration and can later remain available for rapid prototyping or previews. It is not the long-term source of truth once parity is verified.

## 4. Repository structure

The imported application should be organized around clear boundaries rather than one large application directory. The final layout may adapt to the framework used by the actual Sites source, but the intended logical ownership is:

```text
/
├─ apps/
│  └─ web/                    # UI / application shell
├─ packages/
│  ├─ simulation-core/        # scenario-agnostic simulation kernel
│  ├─ application/            # use cases / orchestration
│  ├─ scenario-schema/        # Scenario Pack contracts and validation
│  ├─ ai/                     # AI provider ports, routing, budgeting
│  ├─ persistence/            # storage interfaces and domain repositories
│  └─ shared/                 # genuinely cross-cutting primitives only
├─ scenario-packs/            # example and custom packs, separate from core
├─ migrations/                # ordered D1 schema migrations
├─ fixtures/                  # deterministic test fixtures and sample worlds
├─ tests/                     # integration / contract / end-to-end tests
├─ docs/
│  ├─ architecture/
│  ├─ specs/
│  └─ runbooks/
├─ .github/workflows/         # CI and later deployment workflows
├─ .env.example               # names only; no secrets
└─ README.md
```

If the imported Sites source already has a sound structure, the migration should preserve working framework conventions and move boundaries incrementally instead of performing a gratuitous rewrite.

## 5. Source migration strategy

The current Sites application is considered the behavioral baseline.

### Phase A — repository foundation

Establish repository conventions, documentation, secret handling, CI expectations, migration policy, and deployment configuration without inventing missing application source.

### Phase B — source import

Export or otherwise retrieve the complete current Sites source and place it in this repository with its build configuration and assets intact. Record a migration baseline commit before structural refactoring.

### Phase C — parity verification

Run the imported application locally and compare its behavior against the existing Sites deployment. Existing scenario loading, persistence, hidden GM state, navigation, and completed Phase 2 behaviors must be treated as regression requirements.

### Phase D — architecture normalization

Only after parity is established should code be moved behind the intended module, persistence, AI, and Scenario Pack boundaries. Refactors must be incremental and test-backed.

### Phase E — independent deployment

Deploy the repository-backed application to Cloudflare. Keep the Sites deployment available until production parity is verified. Switch the independent deployment to canonical status only after verification.

## 6. Environment model

Use three logical environments:

- **local** — developer machine, deterministic fixtures, local database/runtime adapters where practical.
- **staging** — repository-backed deployment for integration and migration verification.
- **production** — owner-only canonical deployment.

Environment configuration must distinguish database IDs, R2 buckets, URLs, AI credentials, and access policies. Production data must never be reused as an ad hoc development database.

## 7. Persistence design

D1 remains the structured persistence target and R2 the binary/object target.

The application should depend on repository interfaces rather than direct SQL throughout the codebase. D1-specific SQL and bindings stay inside the persistence adapter layer.

Migrations are append-only once used outside local development. Every schema change receives an ordered migration. CI should be able to validate migration syntax and a fresh-database apply path.

The hidden-GM-state boundary remains explicit. Player-visible state and privileged simulation state must not be mixed merely because the deployment is single-user.

## 8. AI orchestration

AI inference is expected to become the largest variable operating cost. The architecture therefore keeps model calls behind an orchestration layer that can:

- select a provider/model by task,
- avoid model calls for deterministic work,
- support deterministic test adapters,
- log request purpose and cost metadata without storing secrets,
- apply future budgets or rate limits,
- preserve domain behavior when providers change.

NPC cognition, narration, memory consolidation, planning, summarization, and similar functions should not call provider SDKs directly from domain entities or UI components.

## 9. Authentication and privacy

The production application may use Cloudflare Access as the outer owner gate. Internal identity/ownership abstractions remain in the application even when there is only one active human user.

The goal is not multi-tenant SaaS account management. The goal is to prevent product architecture from depending on a hardcoded identity and to keep data ownership boundaries explicit.

## 10. CI and quality gates

The repository should eventually require the following checks before production deployment:

1. dependency installation from lockfile,
2. formatting/lint validation,
3. TypeScript typecheck,
4. unit tests,
5. scenario-schema validation tests,
6. migration validation,
7. application build,
8. critical integration tests,
9. deterministic simulation regression tests.

CI should not require production secrets for ordinary pull-request validation.

## 11. Branching and change management

Keep the workflow lightweight:

- `main` is always intended to be deployable.
- Non-trivial work happens on short-lived feature/foundation branches.
- Pull requests are used for meaningful architecture changes, migrations, or features so the diff and test result are reviewable.
- Avoid maintaining a permanently divergent `develop` branch unless actual workflow pressure later justifies it.

This is intentionally simpler than a startup-scale GitFlow model.

## 12. Cost posture

The system should be designed to remain near zero fixed hosting cost for personal usage when possible. The architecture should prefer Cloudflare Workers/static assets, D1, R2, and Access within their applicable free allowances before introducing paid infrastructure.

Cost optimization must not compromise source durability, migration discipline, backups, or architecture boundaries. AI inference is treated separately as the most likely variable expense.

## 13. Migration safety rules

- Do not delete or disable the current Sites deployment during migration.
- Do not recreate the current app from screenshots or prose when source can be exported.
- Do not mix production secrets into the repository.
- Do not point local tests at the production D1 database.
- Do not hardcode Scenario Pack-specific rules into the simulation core.
- Do not restructure imported source until a baseline build and parity test exist.
- Do not make the Cloudflare deployment canonical until persistence and behavior parity are demonstrated.

## 14. Implementation sequence

1. Bootstrap repository metadata and developer documentation.
2. Add `.gitignore`, `.env.example`, tool/version policy, and local setup documentation.
3. Add the imported Sites source as an identifiable baseline commit.
4. Establish package manager lockfile and reproducible install/build commands based on the imported application.
5. Add CI for install, typecheck, tests, and build.
6. Establish local/staging/production configuration separation.
7. Formalize D1 migrations and persistence adapters.
8. Formalize R2 object-storage lifecycle and adapters.
9. Isolate the simulation kernel, module contracts, Scenario Pack schema, and AI orchestration layer behind explicit interfaces.
10. Add deterministic fixtures and regression tests.
11. Deploy a staging Cloudflare build from the repository.
12. Verify parity with Sites.
13. Configure owner-only production access.
14. Deploy the independent canonical version.
15. Retain Sites only as a prototype/preview surface if it continues to be useful.

## 15. Definition of done

This foundation is complete when:

- the complete working Simulation OS source is stored in this private repository;
- a new local checkout can install, test, build, and run from documented commands;
- local, staging, and production configuration are separated;
- D1 and R2 are accessed through explicit adapters with versioned migrations/configuration;
- Scenario Packs remain outside the generic simulation kernel;
- AI provider calls are centralized behind orchestration interfaces;
- CI protects `main` with repeatable quality checks;
- an independent owner-only Cloudflare deployment passes parity checks against the current Sites application;
- the GitHub repository, not Sites or a chat conversation, is the canonical development source.

## 16. Known external dependency

The only blocking input for full migration is the **actual current ChatGPT Sites source/export**. This repository is currently empty, and the GitHub connector cannot extract Sites source by itself. Until that source is available, repository work must remain foundation-only and must not fabricate replacement application code.
