# Agent-run Foundation: reliability and engine plan

Ticket: `aigovops-foundation/aigovops#133` · Read-only plan · 22 Dec 2026.

Devin's half of the joint plan with Claude: reliability, self-repair, the automation engine,
consolidation, and risk. Related reviews are not repeated (`docs/estate-fit-review.md`,
`docs/agent-team.md`, PR #130 `docs/estate-scan-2026-12.md`, `Omni-Rapp-June-2026/HOSTING.md`).
Security weaknesses are **raised privately** in the Devin session, never in this public repo.

## Plain disagreements

1. **99% agent-run steadiness cannot be layered onto one stateful droplet.** Static sites reach
   99.9%+ with zero agent work; a single VM holding Omni, Postgres, the ledger, and Beacon lab does
   not (`aigovops-library-june-ken-bob/estate.yaml`). Shrink always-on servers first.
2. **Agents should not restart servers over SSH.** Standing SSH/root access for an LLM creates a
   bigger blast radius than the outages it fixes. Process restarts belong to `systemd`
   (`Omni-Rapp-June-2026/deploy/omni.service`) and Fly (`aigovops-library-june-ken-bob/fly.toml`);
   agent self-repair stays in GitHub (CI reruns, revert PRs, link-fix PRs).
3. **Five auto-started tickets/day is too high for smallest paid plans.** In
   `aigovops-library-june-ken-bob#139`, five auto-starts/day plus retries can exhaust monthly
   quotas on minor churn. Cap auto-starts at **2/day (10/week)** and require nightly batching
   (`queue/TRIAGE.md` step 3) first.

## 1. What must stay up

Public reading must survive any server being down. Today the rendered Library breaks that rule: it
serves behind Omni's rules door on droplet A (`estate.yaml`, `estate-uptime.json`).

| Surface / service | Source read | Visitor impact if down | Static? | Cheapest sound home |
|---|---|---|---|---|
| Foundation site (`www.aigovops-foundation.com`) | `aigovops-foundation-site-redesign-June2026-ken-and-bob/CLAUDE.md`, `estate-uptime.json` | Porch, stories, RSS, Gate Check, Academy | Already static | GitHub Pages + Cloudflare CDN |
| Practice café (`practice.aigovops-foundation.com`) | `estate.yaml`, `estate-uptime.json` | Levelled 100–400 worksheets, Wren Card | Already static | GitHub Pages + Cloudflare CDN |
| Project Pages (Beacon, Umbrella, Lantern, NCW, Open Source v4, Next Gig AI, Get To Yes `dist/`) | `estate-uptime.json`, `docs/estate-fit-review.md` | Specs, client-side tools, PWAs | Already static | GitHub Pages |
| How AI Works course site | `how-ai-works/CLAUDE.md` | Published course modules and viewer | Already static | GitHub Pages (built from private repo) |
| Library rendered (`community.aigovops-foundation.com/library/`) | `estate.yaml`, `estate-uptime.json` | Six Library pages behind consent cookie | **Yes** — serve static; keep offline badge | GitHub/Cloudflare Pages (survives droplet loss) |
| Community platform / Omni (`community.aigovops-foundation.com`) | `estate.yaml`, `Omni-Rapp-June-2026/HOSTING.md`, `docs/BREAK-GLASS.md` | Sign-in, directory, steward holds, ledger | No (single-writer gate) | One small container/droplet + Cloudflare Tunnel + off-region R2 backup |
| Library core (`aigovops-library-core.fly.dev`) | `aigovops-library-june-ken-bob/fly.toml`, `estate.yaml` | Live Yes-Gate demo; hub degrades to offline badge | Partially (offline badge exists) | Fly.io with `auto_stop_machines = true` (currently `false` in `fly.toml`) |
| Beacon lab (`beacon-lab.aigovops-foundation.com/api/status`) | `estate-uptime.json`, `aigovops-beacon/lab-service/fly.toml` | Lab API (runs on Omni droplet per `estate-uptime.json`) | Mostly — static guide + client signer | Scale-to-zero Fly app or local Docker; move off Omni droplet |
| Postiz (`social.aigovops-foundation.com`) | `linkedin-tuesday.yml`, `social-post.yml` | Tuesday LinkedIn post (no visitor impact) | **Yes** | Retire server; post via direct API or `scripts/build_content.py` draft |
| Founders' Control Room + CRM (`aigovops.floot.app`) | `queue/WORK.md`, `docs/estate-fit-review.md` | Founders-only tap UI & CRM (GitHub is fallback) | No (Postgres app) | Keep on Floot |

## 2. Targets

Measured status reflects `estate-uptime.yml`, `estate-interaction-crawl.yml`,
`Omni-Rapp-June-2026/scripts/control_watchdog.py`, and `Omni-Rapp-June-2026/docs/BREAK-GLASS.md`.

| Public service | Availability | Speed (TTFB / LCP) | Time to notice | Time to recover | Backup age & restore test | Measured today? |
|---|---|---|---|---|---|---|
| Static sites & Library reading (once static) | 99.9% | < 400 ms / < 2.0 s | ≤ 30 min (`estate-uptime.yml`) | ≤ 15 min (revert + rebuild) | Git is backup | **Up & notice: yes.** Speed: no. |
| Community platform (Omni) | 99.5% | < 800 ms / < 2.5 s | ≤ 15 min (`omni-control-watchdog.timer`, `healthchecks.io`) | ≤ 10 min restart; ≤ 2 h rebuild (`BREAK-GLASS.md`) | ≤ 24 h off-region dump; monthly restore drill | **Notice & dump age: yes.** Availability %, speed, off-region restore: **no** (`estate.yaml` `offsite-backup` unverified). |
| Library core (Fly) | 99.0% | < 1.5 s cold / < 500 ms warm | ≤ 30 min (`estate-uptime.yml`) | ≤ 15 min (`fly deploy`) | ≤ 24 h volume snapshot | **Notice: yes.** Speed, availability %, restore: **no**. |
| Beacon lab | 98.0% | < 1.5 s API | ≤ 30 min (`estate-uptime.yml`) | ≤ 15 min | Ephemeral | **Notice: yes.** Speed & availability %: **no**. |

## 3. Self-repair and the single pause switch

**Agent fixes alone:**
- *Flaky CI:* rerun failed jobs once (e.g. OPA download flake in `Omni-Rapp-June-2026/CLAUDE.md`).
- *Bad merge:* if main CI or `verify-on-merge.yml` fails after a merge, open one `git revert` PR (`ready:lite`, `discovered`); never push directly to `main`.
- *Dead link / broken button:* `estate-interaction-crawl.yml` failures become one batched fix PR.
- *Crashed daemon:* `systemd` (`Restart=always`) and Fly's supervisor restart it — not an agent.

**Founder required:** credential/SSO rotation (`BREAK-GLASS.md`), DNS/TLS/Cloudflare Tunnel changes
(`aigovops-beacon/lab-service/fly.toml`), member data restores or fresh droplet builds, any failed
revert PR, and billing/mail outages.

**Exact stop rule:** at most **2 auto-attempts** per incident (or **1 revert PR**). Stop immediately,
add `blocked`, and alert founders if: a revert PR fails CI; the same service flips DOWN twice in
24h; a fix touches `policies/`, `.github/`, `deploy/`, auth, or data stores; or the pause switch is
open.

**Single "pause everything" switch:** today pauses are split across `claude-paused` in any org repo
(`queue/WORK.md`), the automerge variable in `.github/workflows/estate-sweep.yml`, and Omni's
steward kill switch (`Omni-Rapp-June-2026/core/mediator.py`). Standardize GitHub automation on **one
open issue labelled `estate-paused` in `aigovops-foundation/aigovops`**. Triage, `estate-sweep.yml`,
Claude worker, and Devin triggers check it first and exit quietly while open; closing it resumes
all of them. Omni's kill switch remains the runtime mirror for droplet effectors.

## 4. Engine for `aigovops-library-june-ken-bob#139`

Do not build it here; this is the implementation spec once founders ratify #139.

**`scripts/estate-sweep.mjs`:**
- Add `evaluateDefaultYes` alongside `evaluateAutomerge`.
- *Shared gates:* `estate-paused` closed; PR open, non-draft, targets `defaultBranch`, `mergeable_state === "clean"`, ≥ 1 green check, zero `CHANGES_REQUESTED`, no hold label or `HOLD`/`WIP`/`do not merge` title, no force-push after checks finished, `now - max(check.completed_at) >= 24h`.
- *`merge-a-small-agent-fix`:* `devin/` or `claude/` branch; linked `ready:lite` `queue` issue; `additions + deletions <= 150`; no files in `policies/**`, `.github/**`, `deploy/**`, `**/CODEOWNERS`, `*secret*`, `*key*`, `*env*`, `*auth*`; clean automated review on head SHA.
- *`merge-a-minor-dependency-update`:* `dependabot[bot]` or `renovate[bot]`; `minor`/`patch` bump only; no files under `.github/workflows/**` or `.github/actions/**`.
- *Receipts:* append a hash-chained NDJSON row (`scripts/ticket-receipt.mjs` pattern) to `ops/receipts/merges.ndjson`.

**`queue/TRIAGE.md`:**
- In step 4, allow triage to add `ready:lite` directly to agent-filed `discovered` tickets rated `ready:lite` with no `blocked-by` overlap and none of the deny-list terms (`money`, `payment`, `stripe`, `mail`, `access`, `role`, `dns`, `domain`, `key`, `secret`, `token`, `delete`, `archive`), capped at **2/day** (max 5 per #139) and skipped if `estate-paused` is open.

**Tests (`test/estate-sweep.test.mjs`, `test/flow-doc.test.mjs`):**
- Refuse: < 24h green, > 150 lines, denied path (including renames), unresolved review comment, force-push after green, major dep bump, any GitHub Action bump, non-lite issue, open `estate-paused`, unreadable files/reviews.
- Accept: clean 24h+ lite agent PR and clean 24h+ minor/patch package bump.
- `flow-doc.test.mjs`: assert `WORK.md`, `TRIAGE.md`, and `FLOW.md` agree on auto-start caps and default-yes classes.

**Failure cases:** check reruns shortening the 24h clock (use `max(completed_at)`); review bot outage (missing review on head SHA → refuse); path/size bypass via pagination or renames (`getAll` files, check `filename` + `previous_filename`, refuse if ≥ 100 files); fine-grained token 403 on private checks (`.github/workflows/estate-sweep.yml` — refuse when `unreadable.length > 0`); flaky-test auto-start loops (dedupe + daily cap).

**Switch off:** open `estate-paused` in `aigovops-foundation/aigovops`, set the automerge variable in `.github/workflows/estate-sweep.yml` to `off`, or revoke the sweep's write token.

## 5. One list, one watcher

Keep **one founder list** (Control Room + one daily Fo text) and **four non-overlapping engines**
(uptime, daily browser crawl, droplet watchdog, nightly repo sweep).

| Tool | Location | Decision | Exact workflow / script to retire or fold |
|---|---|---|---|
| Control Room (`aigovops.floot.app`) | `Omni-Rapp-June-2026` (`mirror/founders-control-room`), `queue/WORK.md` | **Keep (one list)** | Fold per-agent lanes in (`docs/estate-fit-review.md` #1) |
| Fo daily taps-needed text | `docs/agent-team.md`, `queue/agents.json` | **Keep** | Retire separate morning brief & repo digest texts |
| `estate-uptime` | `aigovops-library-june-ken-bob/.github/workflows/estate-uptime.yml` | **Keep (HTTP up)** | 30-min flip-only probes |
| `estate-interaction-crawl` | `aigovops-library-june-ken-bob/.github/workflows/estate-interaction-crawl.yml` | **Keep (daily browser)** | Absorb `estate-truth.yml` assertions & mobile check from `estate-walk.yml` |
| `Healthchecks` + `control_watchdog.py` | `Omni-Rapp-June-2026/scripts/control_watchdog.py`, `deploy/omni-control-watchdog.timer`, `core/services.py` | **Keep (droplet/backups)** | Add dead-man's pings for `estate-uptime.yml` and `estate-sweep.yml` |
| `estate-sweep` | `aigovops/.github/workflows/estate-sweep.yml`, `scripts/estate-sweep.mjs` | **Keep (nightly repos)** | Drop the `claude` job in `estate-sweep.yml` |
| Nightly triage digest | `aigovops/queue/TRIAGE.md` | **Keep (routing)** | One compact block; no separate founder mail |
| `founders-digest` | `aigovops-library-june-ken-bob/.github/workflows/founders-digest.yml` | **Retire** | Delete `founders-digest.yml` and `scripts/founders-digest.mjs` |
| `control-board` / taps list (`Omni#502`) | `aigovops/scripts/control-board.mjs` | **Retire** | Delete `scripts/control-board.mjs` & `test/control-board.test.mjs` |
| `agent-board` | `aigovops/scripts/agent-board.mjs` | **Retire** | Delete `scripts/agent-board.mjs` & `test/agent-board.test.mjs` after Control Room fold-in |
| `estate-truth` | `Omni-Rapp-June-2026/.github/workflows/estate-truth.yml` | **Retire (fold)** | Move content checks to `estate-uptime.json`; delete `estate-truth.yml` |
| `estate-walk` | `Omni-Rapp-June-2026/.github/workflows/estate-walk.yml` | **Retire (fold)** | Remove schedule (manual-only `effectors/user_agent.py`) |

Also retire `Omni-Rapp-June-2026/deploy/omni-ci-watchdog.timer` (duplicated by `estate-sweep.yml`)
and the daily cron live-uptime tier in `aigovops-foundation-site-redesign-June2026-ken-and-bob/.github/workflows/automation-v3.yml` (keep push/PR only).

## 6. Fewer moving parts

**Keep intact:** Get To Yes (`community-ai-guide-app`), How AI Works (`how-ai-works`), Next Gig AI
(`next-gig-ai`), and the standards work (`One-ai-Receipt-aigovops-foundation`, `aigovops-beacon`,
`aigovops-lantern`, `aigovops-policy-foundry`, `umbrella-govops`).

| Target | Action | Source read | Risk |
|---|---|---|---|
| `droplet-b` (nyc1) | **Retire** | `estate.yaml` (same DC as A, no ingress) | Replace peer backup with off-region R2 first |
| Postiz (`social.aigovops-foundation.com`) | **Retire** | `linkedin-tuesday.yml`, `social-post.yml` | Lose self-hosted UI; Tuesday post uses direct API/draft |
| `bobrapp/review-builder`, `OpenConvention-rapp-v1`, `niall-search-os` | **Remove from `queue/estate-repos.json`** | `queue/estate-repos.json` | Personal repos leave Foundation sweep |
| `aigovops-old`, `taban-inbound`, `foundation-mono-dryrun` | **Archive / delete** | `estate.yaml`, PR #130 | Complete private secret checks first (raised privately) |
| `next-gig-ai` `floot-app/` & `mobile/` | **Remove** | `docs/estate-fit-review.md` | None — frozen/unbuilt |
| `aigovops/scripts/monorepo/` | **Freeze / remove** | `MONOREPO.md` (shelved 2026-12-16) | Restore from git if revived |
| `aigovops-ncw-ai-camp`, `aigovops-vendor-rfi` | **Freeze (quarterly bumps)** | `queue/estate-repos.json`, `estate.yaml` | Slower dep updates; static sites unaffected |
| Private-repo crons (`how-ai-works`, `community-ai-guide-app`) | **Throttle to daily/push-only** | PR #130 | Slower external drift notice; major CI-minute savings |

## 7. Running on the smallest plans

**What breaks first:** Claude's hourly cloud worker (`queue/WORK.md`) polling 24x/day when idle;
`estate-sweep.yml`'s daily `claude-code-action`; unbatched Devin `discovered` and `ready:ultra`
runs; private-repo 15-min/hourly Actions crons (`how-ai-works`, `community-ai-guide-app`, PR #130);
and fixed-cost servers (`droplet-b`, Postiz, always-on Fly).

**How to batch so it fits:**
1. Cut Claude's cloud worker from **hourly to 2x/day**, exiting with zero model calls when no `worker:claude` ticket is started.
2. Remove the `claude` job from `.github/workflows/estate-sweep.yml`.
3. Batch `discovered` docs/link/copy tickets per repo into **one weekly batch ticket** (`queue/TRIAGE.md` step 3).
4. Keep `ready:ultra` human-triggered; route batched `lite`/`normal` work to Claude, triage/ultra to Devin.
5. Enable `auto_stop_machines = true` in `aigovops-library-june-ken-bob/fly.toml`; retire `droplet-b` and Postiz.

## 8. Five biggest risks

1. **Two people hold all keys (mostly one).** `estate.yaml` shows Bob holding registrar, hosts, and credentials, Ken holding `.org`, and `CODEOWNERS` inert without write access. *Fix:* shared org 1Password vault, both founders as verified org owners with SSH/registrar recovery, and a 30-minute break-glass drill.
2. **Unverified off-region backups in one datacenter.** `estate.yaml` marks `offsite-backup` `verified: false`; both droplets sit in `nyc1`. *Fix:* nightly encrypted dumps to off-region R2 plus a monthly automated restore drill verified by `control_watchdog.py`.
3. **Hollow-green monitoring.** Silent failures hit `control_watchdog.py` (broken gate hid backup alarms), `estate-interaction-crawl.yml` (23-day stall), and `reusable-red-main-watchdog.yml` (`startup_failure`, `Omni-Rapp-June-2026/CLAUDE.md`). *Fix:* `healthchecks.io` dead-man's pings plus non-zero-work assertions on every core watcher.
4. **Prompt injection and secret exposure.** Untrusted PR/issue/feed text enters triage, sweep, and site builds (`estate-sweep.yml`, site `CLAUDE.md`), and historical secret hits exist (PR #130; **raised privately**). *Fix:* deterministic JS merge/start gates only, single `estate-paused` switch, and private rotation before enabling default-yes merges.
5. **Public reading coupled to one server.** Losing droplet A drops Omni, the rendered Library (`estate.yaml`, `estate-uptime.json`), and Beacon lab. *Fix:* serve Library reading from static Pages and move Beacon lab off droplet A.

## Proposed tickets (ranked by value for effort — not filed)

1. **Single `estate-paused` switch** — *Outcome:* one open `estate-paused` issue in `aigovops-foundation/aigovops` halts triage, sweep merges, and both workers. *Where:* `aigovops` (`queue/WORK.md`, `queue/TRIAGE.md`, `scripts/estate-sweep.mjs`, `.github/workflows/estate-sweep.yml`). *Proof:* unit tests pass; manual sweep skips merges while `estate-paused` is open.
2. **Retire overlapping watchers and digests** — *Outcome:* retire `founders-digest.yml`, `estate-truth.yml`, scheduled `estate-walk.yml`, `scripts/control-board.mjs`, and `estate-sweep.yml`'s `claude` job; fold truth checks into `estate-uptime.json`. *Where:* `aigovops`, `aigovops-library-june-ken-bob`, `Omni-Rapp-June-2026`. *Proof:* all three CI suites pass; scheduled workflow runs drop ≥ 50%.
3. **Dead-man's pings on the three core watchers** — *Outcome:* `estate-uptime.yml`, `estate-interaction-crawl.yml`, and `estate-sweep.yml` ping `healthchecks.io` only after non-zero work succeeds. *Where:* `aigovops-library-june-ken-bob`, `aigovops`. *Proof:* non-zero-work tests pass; live green ping recorded for each.
4. **Automated monthly off-region Omni restore drill** — *Outcome:* nightly off-region dumps + monthly automated restore into a throwaway container verified by `control_watchdog.py`. *Where:* `Omni-Rapp-June-2026` (`scripts/control_watchdog.py`, `deploy/`). *Proof:* `control_watchdog.py --no-alert` green; `estate.yaml` `offsite-backup` becomes `verified: true`.
5. **Decouple public Library reading from droplet A** — *Outcome:* rendered Library pages serve from static Pages with offline fallback; `fly.toml` sets `auto_stop_machines = true`. *Where:* `aigovops-library-june-ken-bob` (`fly.toml`, `.github/workflows/pages.yml`, `estate-uptime.json`). *Proof:* all six Library pages return 200 with zero dead links while droplet A is unreachable.
6. **Default-yes merge engine for `aigovops-library-june-ken-bob#139`** — *Outcome:* after #139 ratification, `scripts/estate-sweep.mjs` adds `evaluateDefaultYes` (24h veto, ≤ 150 lines, deny-list, clean review, no Action bumps) and writes `ops/receipts/merges.ndjson`. *Where:* `aigovops` (`scripts/estate-sweep.mjs`, `test/estate-sweep.test.mjs`, `queue/WORK.md`, `queue/TRIAGE.md`). *Proof:* `npm test` + 12 new `estate-sweep.test.mjs` cases pass; dry-run classifies open PRs without merging.
7. **Two-founder break-glass access drill** — *Outcome:* both founders hold verified org-owner, 1Password, SSH, and registrar recovery access; `CODEOWNERS` active for both. *Where:* `aigovops-library-june-ken-bob` (`estate.yaml`, `CODEOWNERS`), `Omni-Rapp-June-2026/docs/BREAK-GLASS.md`. *Proof:* both founders complete one timed read-only check; `estate.yaml` `people` rows marked `verified: true`.
8. **Trim estate sprawl** — *Outcome:* remove personal repos from `queue/estate-repos.json`, retire Postiz and `droplet-b`, delete dormant `next-gig-ai` shells, and throttle private-repo crons. *Where:* `aigovops`, `aigovops-foundation-site-redesign-June2026-ken-and-bob`, `next-gig-ai`. *Proof:* `estate-sweep.mjs` green on trimmed list; Tuesday LinkedIn posts without Postiz; private Actions minutes drop.
