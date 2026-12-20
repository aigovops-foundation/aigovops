# GitHub estate scan, December 2026

Ticket: aigovops-foundation/aigovops#129. Scanned on 20 Dec 2026, after the move from the personal
account.

This is a look-only scan. No code, setting, visibility, archive state or transfer was changed in any
repository, and no ticket was filed. Secrets and employer or client material are named by repository
only; the detail is held privately for the founders.

## What was read, and what was not

- **Read:** a full clone (every branch, full history) of 91 repositories in `aigovops-foundation`
  (37 active, 54 archived; 31 public, 60 private) and of 13 of the 15 named `bobrapp` repositories.
  No other `bobrapp` repository was opened, read or listed.
- **Checks run:** file and history facts from the clones, a search for old personal-account
  addresses at the tip of each default branch, a secret scan over full history (gitleaks 8.30.1,
  each hit then sorted by hand into test fixture or real-looking), and one request to each
  repository's Pages address, old and new.
- **No access:** `bobrapp/bob-rapp-vp-ai-southern` and `bobrapp/public-sites`.
- **Not checked,** because the GitHub API was not reachable from the scan machine:
  - Actions run results (which workflows fail on main, and minutes used);
  - webhooks and deploy keys;
  - Pages settings and custom domains set in settings rather than in a `CNAME` file;
  - repository topics, so the 11 `bobrapp-experiments` repositories could not be told apart. They
    were scanned with all the others.

"Old address" below means `github.com/bobrapp/...` or `bobrapp.github.io/...`.

## Part 1. The 15 repositories still in the personal account

"Material" is employer or client material: yes, no or unsure. Webhooks and deploy keys were not
checked for any of them.

| Repository | Looks like | Material | A move would break | Verdict |
|---|---|---|---|---|
| `role-applications` | Personal | unsure | Live Pages site at the old address (answers today, and is not one of the 5 forwarded sites); a `gh-pages` branch; 5 workflows, 2 on a schedule | **stay** |
| `bob-rapp-vp-ai-southern` | no access | no access | Old Pages address does not answer today; rest not checked | **founder decides** |
| `Rapp-cancel-vendors` | Personal, with some Foundation records | unsure | 6 workflows, 5 on a schedule, which would start counting against the Team plan; old Pages address does not answer today | **founder decides** |
| `perplexity-artifacts` | Personal and Foundation mixed | unsure | 1 workflow that publishes share links | **stay** |
| `perplexity-artifacts-personal` | Personal | yes | Nothing found | **stay** |
| `public-sites` | no access | no access | Old Pages address answers today; rest not checked | **founder decides** |
| `Portal-Modernization-Strategy` (archived) | Personal prototype | unsure | Nothing found | **founder decides** |
| `Enterprise-AI-Workflow-Benchmarking-App` (archived) | Personal prototype | unsure | Nothing found | **founder decides** |
| `pioneer-bakeoff` (archived) | Personal prototype | unsure | Nothing found | **stay** |
| `ignite-agent-play` (archived) | Personal prototype | no | Nothing found | **stay** |
| `InnovateAgility` (archived) | Someone else's | unsure | Nothing found | **stay** |
| `rory-voice-amplifire` (archived) | Someone else's | unsure | Nothing found | **stay** |
| `bignetworkco1` (archived) | Personal, a 2023 starter template | no | 1 workflow, not scheduled | **stay** |
| `demo6rorapp` (archived) | Personal, a 2023 starter template | no | 1 workflow, not scheduled | **stay** |
| `Full-Size-SUV-Lease-Finder-UI` (archived) | Personal prototype | no | Nothing found | **stay** |

None of the 13 that were read has a `CNAME` file, a LICENSE, or a link from a Foundation repository
that a move would break. None looks like Foundation product work, so none earns a **move**.

`perplexity-artifacts`, `perplexity-artifacts-personal` and `pioneer-bakeoff`: secret found: check
privately.

## Part 2. Every repository in `aigovops-foundation`

### 1. Links that still point at the old address

Dated logs, transcripts, exports and session records were skipped (about 400 lines, nearly all in
`perplexity-artifacts-foundation`). Archived repositories were skipped.

| Repository | Finding | One-line fix |
|---|---|---|
| `aigovops-foundation-site-redesign-June2026-ken-and-bob` | Old Pages links to `aigovops-beacon` and `umbrella-govops` in `HIBT.md` and `scripts/test-unit-v3.js`. These do not forward. | Change to `aigovops-foundation.github.io/<repo>/`. |
| `Omni-Rapp-June-2026` | Old Pages links to `aigovops-beacon` and `umbrella-govops` in `data/library.json`. These do not forward. | Change to the new Pages address. |
| `openclaw-installer` | Old git address in 16 files and old Pages address in 3, including `.github/workflows/release.yml` and two PDFs in `public/`. Both forward today. | Replace in source; regenerate the two PDFs. |
| `webhook-sentinel` | Old git and Pages addresses in `docs/demo/data.js`. Both forward today. | Replace with the new addresses. |
| `aigovops-lantern` | Old git addresses for three repositories in `release-notes-v0.1.0-alpha.md`. They forward. | Replace, or leave as a dated release note. |
| `umbrella-govops` | Old git address for `aigovops-lantern` in `docs/index.html`. It forwards. | Replace with the new address. |
| `bob-rapp-vp-ai-builders-precisely-nov-2026` | Old git address for itself in `video/studio.html`. It forwards. | Replace with the new address. |
| `aigovops-beacon`, `aigovops-library-june-ken-bob`, `aigovops-foundation-site-redesign-June2026-ken-and-bob`, `Omni-Rapp-June-2026` | Links to the bare `bobrapp.github.io` root in 4, 6, 8 and 2 files. The root is not a moved repository. | Decide what each should point at, then replace. |

Old Pages addresses answer "not found" for every moved repository. For the 5 sites in
`bobrapp.github.io/404.html` the not-found page then forwards in the browser; a link checker that
does not run scripts will still see a failure.

### 2. Secrets or credentials, now or in history

Test fixtures, placeholders and fingerprints were set aside. What is left:

Public repositories:

- `aigovops-foundation-site-redesign-June2026-ken-and-bob` — secret found: check privately
- `aigovops-library-june-ken-bob` — secret found: check privately
- `ai-govops-foundation-audit-v1` (archived) — secret found: check privately
- `ai-bob-setup-agent` (archived) — secret found: check privately
- `aigovops-Replay` (archived) — secret found: check privately
- `nexus-of-everything` (archived) — secret found: check privately
- `aigovops-beacon` — secret found: check privately
- `aigovops` — secret found: check privately

Private repositories:

- `aigovops-redesign-agent-and-oversight-june-v1` (archived) — secret found: check privately
- `vendor-decision-console` — secret found: check privately
- `foundation-mono-dryrun` (archived) — secret found: check privately
- `agentflow-studio`, `ai-agent-academy`, `aigovops-v1-rapp`, `claim-commander`, `happy-team-tool`,
  `linkedin-shield`, `vendor-badge-boost`, `wix-weaver` (all archived) — secret found: check privately

One-line fix for each: revoke or rotate the credential at its issuer first, then decide whether the
history needs rewriting. Removing the file is not enough, and archiving does not hide history.

### 3. Employer or client material

- `bob-rapp-svp-ai-governance-synchrony-sept-2026` — check privately
- `bob-rapp-vp-ai-builders-precisely-nov-2026` — check privately
- `builder-commons` — check privately
- `ai-config` — check privately
- `bob-ai-rapp-com` — check privately
- `taban-inbound` — check privately
- `vercel-investment-diligence-2026` (archived) — check privately
- `perplexity-artifacts-foundation` — check privately

All eight are private. One-line fix for each: the founders decide whether it belongs in a Foundation
organization or goes back to a personal account.

### 4. Missing LICENSE or README on a public repository

| Repository | Missing | One-line fix |
|---|---|---|
| `aigovops-foundation-site-redesign-June2026-ken-and-bob` | LICENSE | Add the licence the founders choose for site content and code. |
| `devin-claude-plugin` | LICENSE | Add a LICENSE. |
| `ai-job-finder` | LICENSE | Add a LICENSE, or make it private. |
| `ai-adi-da-university-of-the-world` | LICENSE | See visibility below; decide that first. |
| `aigovops-Replay`, `aigovops-prompt-studio` (archived) | README | Leave; note it if either is ever unarchived. |
| `AI-Bob-All-in-One-Deployment-Kit`, `AI-Bob-Complete-Repository-Package`, `ai-artistic-agent-aigovops`, `aiupdates`, `examples-hello-world`, `examples-with-fresh`, `model-council-agent`, `nexus-of-everything`, `vibe-rant-framework` (archived) | LICENSE | Make private, or unarchive once to add a LICENSE. |

### 5. GitHub Actions

Run results were not checked (see the top), so "fails on main" is open for every repository. From
the workflow files alone:

| Repository | Finding | One-line fix |
|---|---|---|
| `how-ai-works` (private) | `credential-production.yml` runs every 15 minutes, about 2,900 runs a month; `credential-monitor.yml` every 4 hours; `pages.yml` twice a day. Each run bills at least one minute. | Run on an event or hourly, or move the job to a public repository. |
| `community-ai-guide-app` (private) | `beta-intake.yml` runs 13 times a day, about 390 runs a month. | Drop to a few runs a day, or trigger on the intake event. |
| `Omni-Rapp-June-2026` (private) | Three daily schedules (`corpus-sync`, `estate-truth`, `estate-walk`), about 90 runs a month. | Keep; check the minutes each uses once run data is readable. |
| `aigovops-library-june-ken-bob` (public) | `estate-uptime.yml` runs every 30 minutes, beside 7 other schedules. Free while public. | Keep; move nothing here into a private repository. |
| `aigovops`, `aigovops-library-june-ken-bob` | Both run a `stale-sweep` and a `repo-sync-check` on a schedule. | Check they are not doing the same job twice. |
| `openclaw-installer`, `aigovops-policy-foundry` (public) | Workflows use macOS runners. Free while public, ten times the Linux rate if either goes private. | Note before any visibility change. |

Scheduled workflows in archived repositories (`Redwood-Draft-June-2026`, `foundation-studio`,
`Omni-v4-June-2026-Foundation-Re-write` and others) do not run while archived.

### 6. Stale repositories that could be archived

| Repository | Finding | One-line fix |
|---|---|---|
| `taban-inbound` (private) | Last commit Aug 2025; nothing in the organization links to it. | Archive, after the check in section 3. |

`ai-adi-da-university-of-the-world` is past six months by five days but is one of the 5 forwarded
sites, so it is linked. Every other active repository has a commit since 20 Jun 2026.

### 7. Visibility

| Repository | Finding | One-line fix |
|---|---|---|
| `ai-adi-da-university-of-the-world` | Public, but its own README calls it a private repository whose source stays private. | Make private (Pages keeps serving `docs/` on the Team plan), or correct the README. |
| `aigovops-redesign-agent-and-oversight-june-v1` | Private and archived, yet its Pages site is live to anyone. See also section 2. | Unpublish Pages, or confirm the site is meant to be public. |
| `Redwood-Draft-June-2026` | Private and archived, yet its Pages site is live to anyone. | Unpublish Pages, or confirm it is meant to be public. |
| `webhook-sentinel` | Private with a LICENSE and a live public Pages demo; it is one of the 5 forwarded sites. | Decide: public source to match the site, or keep as is on purpose. |
| `community-ai-guide-engine` | Private with a LICENSE and described as a shared engine. | Decide whether it is meant to be public. |
| `ai-job-finder` | Public, not Foundation work, no LICENSE. | Make private or move to a personal account. |
| `vendor-decision-console`, `get-to-yes-beta-testers` | Private, and should stay so: the descriptions say they hold household and tester details. | No change; never make public. |

`how-ai-works` is private with a public Pages site by a written rule in its own house rules. No
finding.

## Top 15 actions

Ranked, most valuable first. These are proposals; no ticket has been filed.

1. **Fix** — the public site repository's secret.
   - Outcome: the credential is revoked at its issuer and the founders have ruled on rewriting history.
   - Where: `aigovops-foundation-site-redesign-June2026-ken-and-bob` — secret found: check privately.
   - Proof: a founder's note that the credential no longer works; a fresh history scan is clean or the exception is written down.
2. **Fix** — the public Library repository's secret.
   - Outcome: the key is retired and nothing still trusts it.
   - Where: `aigovops-library-june-ken-bob` — secret found: check privately.
   - Proof: a founder's note naming the replacement; the old key verifies nothing.
3. **Fix** — a private, archived repository that is still published.
   - Outcome: the Pages site is taken down or confirmed, and its secret is retired.
   - Where: `aigovops-redesign-agent-and-oversight-june-v1` — secret found: check privately.
   - Proof: the Pages address answers "not found", or a founder's note says it stays.
4. **Fix** — secrets in four public archived repositories.
   - Outcome: each credential is revoked; each repository is made private or left public by decision.
   - Where: `ai-govops-foundation-audit-v1`, `ai-bob-setup-agent`, `aigovops-Replay`, `nexus-of-everything` — secret found: check privately.
   - Proof: four revocation notes and a visibility decision for each.
5. **Decide** — a public repository that calls itself private.
   - Outcome: the repository's visibility matches its README.
   - Where: `ai-adi-da-university-of-the-world`.
   - Proof: the README and the visibility agree; the Pages site still answers.
6. **Decide** — eight private repositories to check for employer or client material.
   - Outcome: each one is ruled Foundation or personal, and the personal ones leave the organization.
   - Where: the eight repositories in Part 2, section 3 — check privately.
   - Proof: a one-line ruling per repository in the founders' private notes.
7. **Fix** — the remaining secrets in private repositories.
   - Outcome: each credential is revoked or ruled harmless.
   - Where: `vendor-decision-console`, `foundation-mono-dryrun`, `aigovops-beacon`, `aigovops` and the eight archived prototypes in Part 2, section 2 — secret found: check privately.
   - Proof: a ruling per repository in the founders' private notes.
8. **Fix** — old Pages links that no longer forward.
   - Outcome: no active repository links to an old Pages address for `aigovops-beacon` or `umbrella-govops`.
   - Where: `aigovops-foundation-site-redesign-June2026-ken-and-bob`, `Omni-Rapp-June-2026`.
   - Proof: a search for `bobrapp.github.io/aigovops-beacon` and `bobrapp.github.io/umbrella-govops` returns nothing outside dated records.
9. **Fix** — scheduled Actions on private repositories.
   - Outcome: the 15-minute and hourly schedules run only as often as they earn.
   - Where: `how-ai-works`, `community-ai-guide-app`.
   - Proof: the month's Actions minutes for both, before and after.
10. **Stay** — the three personal archives and the job-search site.
    - Outcome: these stay in the personal account, and their secrets are checked there.
    - Where: `bobrapp/role-applications`, `bobrapp/perplexity-artifacts`, `bobrapp/perplexity-artifacts-personal` — secret found: check privately (the two archives).
    - Proof: the pending-move list no longer carries them.
11. **Decide** — the household vendor tracker and the two repositories that could not be read.
    - Outcome: a ruling for each: move, stay or split the Foundation records out.
    - Where: `bobrapp/Rapp-cancel-vendors`, `bobrapp/bob-rapp-vp-ai-southern`, `bobrapp/public-sites`.
    - Proof: a ruling per repository; if any moves, its Pages address and schedules are listed first.
12. **Fix** — finish the checks this scan could not run.
    - Outcome: Actions results, webhooks, deploy keys, Pages settings and topics are read for every repository.
    - Where: `aigovops-foundation` (all) and the 15 `bobrapp` repositories; needs GitHub API read access for the scanner.
    - Proof: a short addendum to this document with the four "not checked" items filled in.
13. **Fix** — LICENSE on active public repositories.
    - Outcome: every active public repository carries a LICENSE.
    - Where: `aigovops-foundation-site-redesign-June2026-ken-and-bob`, `devin-claude-plugin`, `ai-job-finder`.
    - Proof: a LICENSE file at the root of each, or the repository is private.
14. **Archive** — the one stale active repository, and unpublish stale Pages.
    - Outcome: `taban-inbound` is archived; the Pages site of `Redwood-Draft-June-2026` is taken down or confirmed.
    - Where: `taban-inbound`, `Redwood-Draft-June-2026`.
    - Proof: the archived flag on one; a "not found" or a founder's note on the other.
15. **Delete-candidate** — the monorepo dry run, and the nine archived personal prototypes.
    - Outcome: the dry run is deleted once its secrets are dealt with; the nine archived `bobrapp` prototypes are dropped from the move list.
    - Where: `foundation-mono-dryrun`; the nine archived repositories in Part 1.
    - Proof: the repository is gone from the organization list; the move list is down to zero.
