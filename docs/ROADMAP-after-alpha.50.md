# Flagridge: roadmap after 0.1.0-alpha.50

Status as of 2026-12-11. Based on a read of the code and release notes, not on a test run. Items marked "unverified" need a run or a closer read before this table is trusted.

alpha.50 is the Praxis → Flagridge rename only; tool behaviour equals alpha.49.3. The work below was not in alpha.50's notes.

## Status

| # | Item | Status | Evidence | Layer |
|---|---|---|---|---|
| 1 | Rebranding | Done, except migration | RELEASE-NOTES-0.1.0-alpha.50.md. No automatic migration: state dir and env vars are renamed by hand | all; skills text |
| 2 | E2E Workflow CI | Partial | `flagridge-runtime/.github/workflows/ci.yml` runs `accept:git-delivery-e2e`; `machine-handoff-chain.mjs`. No single BA→Architect→Developer→Quality pipeline on PR and pre-release | CI, scripts |
| 3 | Human Approval Gates | Mostly done (alpha.49.3) | Decision ledger outside the repo, content binding, re-check on read. Open: independent verification of a person (`personVerified: false`) | Core, Runtime |
| 4 | Workflow Recovery | Mostly open | Only the `resume-architecture` skill. No Runtime resume/retry/duplicate-run guard found | Runtime; small skill change |
| 5 | Workflow Dashboard | Open | Event log is designed to be readable by a dashboard (`workflow-events.ts`); no UI | new UI |
| 6 | Agent Handoffs | Partial | `machine-handoff-*` scripts, contracts in core. No versioning of handoff standards | Core; skills |
| 7 | Jira Integration 2.0 | Partial (unverified) | `jira-workflow-acceptance.mjs`, `jira-readiness.mjs`, `docs/jira-vs-local.md`. Conflict handling not confirmed | Runtime; `jira-role.md` |
| 8 | Observability | Partial | `traceId` per Work Item, `callId`, duration, status, hash-chained log. No metrics, no hang diagnostics | Core, Runtime |
| 9 | Acceptance Stabilization | Unknown | Needs a full run of all `accept:*` scripts | tests |
| 10 | Release Automation | Partial | `release.yml` per repo, `check-coordinated-release.mjs`, `publish-gitlab-release.mjs`. No rollback, no single orchestrator across repos | CI, scripts |

Also open: the GitHub repositories are renamed separately (alpha.50 notes); until then the old `praxis-*` addresses stay valid. alpha.50 has no release checklist (alpha.49 has `docs/releases/0.1.0-alpha.49/RELEASE-CHECKLIST-alpha.49.md`).

## Release decision

Next release: `0.1.0-alpha.51` (decided 2026-12-11). Users get one announcement document that covers alpha.50 (the rename) and alpha.51 together. Its content is fixed only when the alpha.51 scope is fixed; draft it after the baseline run below.

## Rules for alpha.51

- Scope is skills only (BA, Architect, Developer, Quality). Runtime, Core and CI items are out unless a skill change cannot work without them; such a case is flagged and decided separately.
- **No functionality is removed.** Changes are additive: existing skills keep their names, inputs and behaviour; existing artifacts stay readable. A duplicate or older skill (for example `resume-ba-work` next to `resume-work`) stays; it can be marked as superseded in its description, not deleted.

## Proposed order

1. **9 Acceptance run** (baseline): run every acceptance script, record failing and flaky ones. Everything below needs a trustworthy baseline.
2. **2 E2E CI**: one pipeline for the four roles, on PR and before release. Uses the baseline from step 1.
3. **8 Observability**: finish on top of the existing event log (timings, hang detection, a "why did it stop" command).
4. **4 Recovery**: resume, retry, duplicate-run protection in the Runtime; skills call it. Uses the event log.
5. **6 Handoffs**: versioned contracts and a completeness check; skill templates follow.
6. **10 Release automation**: orchestrator, compatibility check, rollback.
7. **7 Jira 2.0**: conflicts, retries, sync errors.
8. **5 Dashboard**: last; reads the event log and recovery state.
9. **3 Approval gates**: remaining hardening only if an independent approval authority is decided on.
10. **1 Migration**: a one-shot `flagridge migrate` for `.praxis` → `.flagridge` and `PRAXIS_*` → `FLAGRIDGE_*`, if existing installs must be carried over.

## Done criteria (per item)

An item is done when: the behaviour exists, an acceptance script covers it and passes in CI, the docs describe it, and the release notes name it.

## To add

Problems from the Praxis chat were not available when this was written. Add them here, each with the item it belongs to.
