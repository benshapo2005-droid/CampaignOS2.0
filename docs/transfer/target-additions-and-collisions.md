# Target Additions and Collisions

## Transfer invariant

The integrated repository is the exact Sites source subset plus documented target additions.

## Immutable endpoints

- Sites source: Simulation OS saved Version 3 at commit `d4770f01aebc9df9a855a4cc88d0bc572ef2bb35`.
- Target baseline: `benshapo2005-droid/CampaignOS2.0` `main` at commit `fc0c9538ad55fe5bf15e9b2b6a320ff5199dcad9`.
- Exact source subset: 148 paths described by `docs/transfer/source-tree-manifest.txt` after the source import.

## Pre-import target inventory

The target baseline contained exactly two tracked paths.

### Collisions

| Path | Target baseline blob | Source blob | Disposition |
|---|---|---|---|
| `README.md` | `ae2bc2e33754240f1594230512a459241faa0f41` | `a14b0e6e3789b9d46d491f636cf17f583f5be073` | The exact Sites source wins at `README.md`. The former target bytes are preserved unchanged at `docs/repository-foundation/README-before-sites-import.md`. |

### Target-only paths retained

| Path | Baseline blob | Disposition |
|---|---|---|
| `docs/superpowers/specs/2026-08-12-repository-deployment-foundation-design.md` | `7186f7e5dd0ecb50c7b1178a2b8ad57d2730f651` | Retained unchanged as target foundation documentation. |

## Transfer additions

These paths are intentionally outside the 148-path Sites source subset and must not be counted as source parity paths.

| Path | Purpose |
|---|---|
| `docs/repository-foundation/README-before-sites-import.md` | Byte-identical preservation of the target baseline README. |
| `docs/superpowers/specs/2026-08-12-repository-deployment-foundation-design.md` | Target-only foundation specification retained from the baseline. |
| `docs/transfer/source-tree-manifest.txt` | Byte-identical copy of the verified 148-path source manifest used for repeatable Git path/mode/blob checks. |
| `docs/transfer/sites-v3-source-provenance.md` | Immutable source, artifact, target, and safety-boundary record for this transfer. |
| `docs/transfer/target-additions-and-collisions.md` | This collision and addition ledger. |
| `.github/workflows/baseline-ci.yml` | Read-only CI for locked install, lint, full tests/build/artifact checks, and source-manifest verification; it has no deployment job. |
| `scripts/verify-source-manifest.mjs` | Git-tree path/mode/blob verifier with canonical manifest SHA-256 enforcement. |
| `tests/source-manifest-verifier.test.mjs` | Disposable-Git-repository contracts proving matching success and mode/blob/path mismatch failure. |

Later transfer commits update this table before the draft PR if they add provenance or non-deploying CI files outside the source subset.
