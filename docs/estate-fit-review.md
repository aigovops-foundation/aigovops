# Estate fit review: Get To Yes, Next Gig AI, the agent team page and the CRM

Ticket: aigovops-foundation/aigovops#121. Reviewed on 18 Dec 2026.

This is a read-only review of how four AiGovOps Foundation tools fit together. No code was changed in
any repository, Floot project or mirror branch. Every example person, address and record number in
this document is invented.

## What was read, and what was not

- **Get To Yes** (`aigovops-foundation/community-ai-guide-app`): `README.md`, `capacitor.config.ts`,
  `docs/PRIVACY-AND-DATA.md`, `src/community.ts`, `src/ui-english.ts`, `src/policy.ts`,
  `src/standards.ts`, `src/standards-catalog.json`, `src/mobile-privacy.ts`,
  `src/learning-resources.ts`, `src/app.ts` and `.github/workflows/`.
- **Next Gig AI** (`aigovops-foundation/next-gig-ai`): `README.md`, `PRIVACY.md`, `SUPPORT.md`,
  `AGENTS.md`, `src/index.html`, `src/app/views.js`, `src/app/coffee.js`, `src/app/autogig.js`,
  `docs/decisions/0010-feedback-driven-changes.md`, `floot-app/README.md` and `mobile/README.md`.
- **The agent team page** (`aigovops-foundation/aigovops`): `scripts/agent-board.mjs`,
  `scripts/control-board.mjs`, `queue/agents.json`, `queue/WORK.md`, `queue/estate-repos.json`,
  `docs/agent-team.md`, `monorepo.json` and `.github/workflows/pages.yml`.
- **The founders' control room and CRM**: `docs/control-room-crm.md` in this repository, folder
  `app/` on branch `mirror/crm-review` of `aigovops-foundation/Omni-Rapp-June-2026` (pages, shell,
  auth, `readEstate.tsx`, `controlBoard.tsx`, `whoIsAsking.tsx`, `founderSeats.tsx`,
  `approvals.tsx`), and the CRM's own deep review in PR #120 (`docs/crm-deep-review.md`, ticket
  #119).

**Relationship to ticket #119 (PR #120).** Ticket #119 reviews the CRM's internal correctness,
security, mail rule, migrations, approvals and standard-CRM gaps (findings F1–F19 and gaps G1–G12).
This document does not repeat those findings; it references them only where they affect how the four
tools meet.

**Invariants kept as given:**

- **Public apps stay zero-server and accountless.** Get To Yes and Next Gig AI collect nothing, run
  no server, enforce `connect-src 'none'`, and require no Foundation account. No proposal below adds
  tracking, UTM/user identifiers, a server or an account to either public app.
- **CRM sources.** People enter the CRM only from Substack export files, manual adds and the
  Foundation's Office 365 metadata (dates and people only, for people already in the CRM). Agents
  suggest changes; founders approve them.
- **The founders' mail rule:** mail only a person with a confirmed first and last name who is fully
  registered and has not unsubscribed.

## Summary

The four tools split cleanly into two public, zero-server community tools (**Get To Yes** and
**Next Gig AI**) and two internal founder/operations surfaces (**the agent team board** and **the
founders' control room + CRM**). The privacy boundary between the public pair and the private pair
is already strong and should stay strict.

The friction sits in three places:

1. **Duplicate operations boards.** Three different places read `queue/estate-repos.json` to list
   what waits on a founder: the control room (`aigovops.floot.app`), `scripts/agent-board.mjs`
   (which is a CLI script with no hosted page and no CI/review checks), and `scripts/control-board.mjs`
   (which writes a numbered list to a GitHub issue). Folding per-agent lanes into the control room
   gives founders one authenticated workspace with safe taps.
2. **Inconsistent outbound hand-offs from the public apps.** Get To Yes links to Substack and
   Foundation support, buries Luma events in a learning catalog, and sends feedback to individual
   founders' mailboxes. Next Gig AI has a clean GitHub-issue feedback dialog and prominent Luma
   links, but no Substack or Foundation support link, and its email fallback points at the
   Foundation's security mailbox.
3. **Dormant shells in `next-gig-ai`.** The frozen `floot-app/` template (behind by 10+ major
   features, untested in CI, server-and-account based) and the unbuilt `mobile/` Capacitor wrapper
   (never built or device-tested) add maintenance confusion without serving users that the GitHub
   Pages PWA and single-file `next-gig.html` do not already serve.

## At a glance

| Tool | Audience | Privacy posture | Hosting today | Sign-in today |
|---|---|---|---|---|
| **Get To Yes** | Organizations & workers checking AI-at-work policies | Offline-first, `connect-src 'none'`, no server, no analytics | TestFlight & Google Play internal (Capacitor 8) + static `dist/` | None |
| **Next Gig AI** | Job seekers & self-organizing pods | Offline-capable, `connect-src 'none'`, no server, no analytics | GitHub Pages (`index.html`), local download (`next-gig.html`), optional `claude.ai` artifact; frozen `floot-app/` and unbuilt `mobile/` not hosted | None (optional user-owned Claude account on `claude.ai`) |
| **Agent team page** | Founders & agents checking queue lanes | Reads GitHub API only; no PII (numeric `crm:` refs only) | Not hosted as a web page (`scripts/agent-board.mjs` CLI only; `pages.yml` deploys `docs/index.html` only) | Local/runner GitHub token (`gh api`) |
| **Control room + CRM** | The two founders only | Founders-only Postgres + insert-only `action_log` (subject to #119 F1) | Floot (`aigovops.floot.app`) | Google (Floot OAuth) or Microsoft; 3 seats for 2 founders |

## Overlaps and gaps

### Overlaps (where two or more tools do the same job)

1. **Listing queue work and what waits on a founder (three overlapping implementations).**
   - The **control room** (`app/pages/_index.tsx`, `app/helpers/readEstate.tsx`, `controlBoard.tsx`)
     reads every repository in `queue/estate-repos.json` through the `AiGovOps Control Room` GitHub
     App, checks CI runs, commit statuses, review-bot findings and default-branch health, and shows
     five groups (`merge`, `drafts`, `approval`, `start`, `blocked`) with one-tap actions.
   - The **agent team board** (`scripts/agent-board.mjs`) reads the same `queue/estate-repos.json`
     via GitHub search (`gh api`) and builds both per-agent lanes (`working`, `ready`, `waiting`,
     `blocked`, `pulls`, `done`) and a "waiting on a founder" list (`Merge`, `Answer`, `Start`).
     Because `agent-board.mjs` does **not** fetch CI check runs, commit statuses or automated review
     findings, any open non-draft PR appears under `Merge` — including red PRs, held PRs or PRs with
     unaddressed review comments. That disagrees with `queue/WORK.md` and with the control room.
   - Meanwhile **`scripts/control-board.mjs`** still exists as a third read-only builder of the same
     waiting list for `Omni-Rapp-June-2026#502`.
   - What `agent-board.mjs` uniquely adds today is **per-agent visibility**: who is working on what,
     `done` in the last 7 days, unassigned (`toAssign`) tickets, and `crm:` record references.

2. **Agent work vs. CRM approvals and `crm:` links.**
   - `scripts/agent-board.mjs` parses one body line (`crm: person:12, deal:3`) from GitHub issues and
     PRs "so the control room and the page can tie agent work to a record".
   - The control room (`mirror/crm-review` `app/`) does not read `crm:` references or `agent-board.mjs`
     at all. Conversely, the control room has an `Approvals` tab (`app/pages/approvals.tsx`) showing
     agent CRM suggestions (`crm_proposals`), which `agent-board.mjs` cannot see because it only
     reads GitHub. A founder checking "what are the agents waiting on?" has to look in two places.

3. **Two mobile Capacitor setups and two Floot codebases.**
   - **Get To Yes** already carries a full, CI-checked Capacitor 8 build (`ios/`, `android/`,
     TestFlight and Play internal uploads on merge, registered organization app ID
     `org.aigovops.communityaiguide`).
   - **Next Gig AI** carries `mobile/` (an unbuilt, device-untested Capacitor wrapper whose own
     `mobile/README.md` notes "Most people never need this" and flags Apple App Store Guideline 4.2
     minimum-functionality risk) and `floot-app/` (a Floot hosted template frozen on 2026-12-10,
     missing 10+ major features added since, not built or tested in CI, and requiring a server with
     email/password sign-in). Having a second Floot codebase in `next-gig-ai` alongside the
     Foundation's Floot control room creates confusion about what the Foundation hosts and supports.

### Gaps (where a hand-off is missing or lands in the wrong place)

| Hand-off | Get To Yes today | Next Gig AI today | Gap |
|---|---|---|---|
| **Newsletter (Substack)** | Optional, locally dismissible browser link to `https://aigovops.substack.com/` after a check/policy and in About. | None anywhere in `src/`. | Next Gig users have no path to opt in to Foundation updates. |
| **Events (Luma)** | `https://luma.com/aigovops` exists only deep inside `src/learning-resources-catalog.json`, not in post-check offers or About. | Linked in Career Guidance and Coffee Asks (`https://luma.com/aigovops`). | Get To Yes users rarely see Foundation events. |
| **Foundation support & site** | Optional, locally dismissible browser link to `https://www.aigovops-foundation.com/support.html` (with an Android build toggle), plus About privacy/support links. | No link to `aigovops-foundation.com` or `support.html`. | Next Gig users have no optional link to the Foundation site or support page. |
| **Product feedback** | `mailto:` links in Standards, About/Privacy and `My policy` go to individual founders' community mailboxes; no GitHub issue link. `src/standards-catalog.json` explicitly warns the address is not yet a verified monitored channel. | In-app **Send feedback** modal (`src/app/views.js`, ADR 0010): prefilled GitHub issue (`member-feedback.yml`), `mailto:` fallback, or Copy; build tag only, no user data. | Get To Yes has no public issue path and routes to personal mailboxes. Next Gig's `mailto:` fallback (`FB_MAIL`) points at the Foundation's **security** mailbox, mixing routine feedback with security disclosures. Neither feeds the `queue` without manual relabelling. |
| **Cross-app discovery** | Does not mention Next Gig AI. | Does not mention Get To Yes. | Both serve overlapping community members under the same zero-server promise, with no mutual link. |
| **Hosted agent team page** | N/A | N/A | `scripts/agent-board.mjs` is not run by any workflow and is not published by `.github/workflows/pages.yml` (`monorepo.json` publishes `docs/` only). There is no live page to open. |

## How people and data should flow

The estate works best with a **hard one-way privacy wall** between the two public apps and the
private founder workspace. No telemetry, no server calls, no user IDs and no tracking query strings
cross from Get To Yes or Next Gig AI to any Foundation service.

```mermaid
flowchart LR
  subgraph public ["Public zero-server apps (connect-src 'none', 0 accounts)"]
    gty["Get To Yes<br/>(iOS / Android / offline web)"]
    ng["Next Gig AI<br/>(GitHub Pages / next-gig.html / optional claude.ai)"]
  end

  subgraph outside ["Voluntary user-initiated browser hops (no tracking params)"]
    sub["Substack newsletter"]
    luma["Luma events"]
    sup["Foundation site & support"]
    ghfb["Public GitHub feedback issue<br/>(build tag only, no PII)"]
    mail["Dedicated Foundation feedback mailbox<br/>(separate from security mailbox)"]
  end

  subgraph ops ["GitHub work queue (public/private repos, no PII)"]
    q["Issues (label: queue) & PRs<br/>Optional numeric ref: crm: person:42"]
    agents["Agents: Devin, Claude, Fo<br/>(read queue, open PRs, propose CRM taps)"]
  end

  subgraph private ["Founders-only Control Room + CRM (aigovops.floot.app)"]
    board["Control Room Home + Agent lanes<br/>(via GitHub App; one-tap Start / Ready / Merge)"]
    crm["CRM (Postgres)<br/>Sources: Substack CSV, manual add,<br/>Office 365 metadata (existing records only)"]
    approvals["Approvals tab<br/>(founder approves/declines agent suggestions)"]
  end

  gty -. "plain link (user chooses)" .-> sub
  gty -. "plain link (user chooses)" .-> luma
  gty -. "plain link (user chooses)" .-> sup
  gty -. "optional issue / mailto" .-> ghfb
  gty -. "optional mailto" .-> mail

  ng -. "plain link (user chooses)" .-> sub
  ng -. "plain link (user chooses)" .-> luma
  ng -. "plain link (user chooses)" .-> sup
  ng -. "Send feedback modal" .-> ghfb
  ng -. "Send feedback email" .-> mail

  ghfb --> q
  q <--> agents
  q --> board
  board -. "numeric ID lookup inside private UI" .-> crm
  agents -. "suggest only" .-> approvals
  approvals -- "founder tap" --> crm

  sub -- "founder drops CSV" --> crm
  mail -- "O365 metadata only (if already in CRM)<br/>or founder manual add" --> crm
```

### Rules for each boundary

1. **Public apps to outside services (user-initiated only).**
   - Every link to Substack, Luma, Foundation support or the sibling app is a plain `https://` link
     that opens only when the user clicks it, carries no query parameters or identifiers, never
     unlocks features, and can be dismissed locally on the device.
   - Neither public app ever sends usage data, policy text, resumes, check verdicts or email addresses
     to the Foundation or the CRM.

2. **Feedback to the queue (never straight into the CRM).**
   - Product bugs and feature ideas belong in GitHub issues (prefilled template, build version only,
     explicit warning not to paste personal details). A maintainer or triage pass labels actionable
     reports `queue`, where they appear on the Control Room board.
   - Non-GitHub users get one dedicated Foundation feedback `mailto:` address — separate from the
     security reporting address (`SECURITY.md`) and separate from individual founders' personal
     mailboxes.
   - Feedback email does **not** automatically create a mailable CRM person. Under the CRM's Office
     365 metadata rule (#119 G8b), mail from an address not already in `person_emails` writes
     nothing; mail from an existing record logs only date, direction and provider ID (no subject or
     body). If a founder wants to track a new correspondent, they add them manually as `held`.

3. **Newsletter and events to the CRM (preserving the founders' mail rule).**
   - Walk-through with an invented example: **Pat Example** (`pat@example.invalid`) runs an offline
     check in Get To Yes or plans a job search in Next Gig AI. Nothing leaves Pat's device. Later,
     Pat clicks the optional Substack link in a browser and subscribes. When a founder drops the
     Substack export CSV into the Control Room (#119 G8a), Pat enters the CRM as **held** (not
     mailable), or **do-not-mail** if email is switched off (#119 F3). Pat becomes mailable only when
     every clause of the founders' mail rule is satisfied: **a confirmed first and last name, full
     registration, and not unsubscribed.**
   - Luma event links stay plain outbound links. Because the CRM currently ingests only Substack
     files, manual adds and Foundation Office 365 metadata, Luma does not feed the CRM unless the
     founders later enable Luma guest file drops (`docs/control-room-crm.md` ticket 7).

4. **GitHub queue to the Control Room and CRM (numeric IDs only).**
   - Public issues and PRs never contain names, email addresses or notes about real people.
   - When an agent ticket or PR relates to a CRM record, its body carries only the numeric reference
     already supported by `scripts/agent-board.mjs` (for example, `crm: person:42, deal:7`).
   - Inside the authenticated Control Room (once #119 F1 closes the preview-link read leak), the UI
     can resolve `person:42` or `deal:7` into a clickable link to `/people/42` or `/deals/7` for
     signed-in founders only.
   - Agents never write to CRM tables directly; every suggested change enters `Approvals` and runs
     through the tap door only after a founder taps Approve (after #119 F2 is fixed).

## Sign-in and hosting

### Today

| Tool / variant | Host | Who signs in | Auth mechanism |
|---|---|---|---|
| **Get To Yes** (mobile + offline web) | App Store / Google Play (currently TestFlight & Play internal) + static `dist/` | End users: **nobody**. Publishers: founders on Apple Developer & Google Play Console. | None in app. |
| **Next Gig AI** (web PWA + download) | GitHub Pages (`main`) + local `next-gig.html` | **Nobody.** | None (local storage or passphrase-locked `.nextgig` file). |
| **Next Gig AI** (`claude.ai` artifact) | `claude.ai` | Optional end-user sign-in to their own Claude account. | Claude platform (outside Foundation control). |
| **Next Gig AI** (`floot-app/`, frozen) | Not hosted by Foundation | If deployed by a third party: end-user email/password accounts. | Floot auth resource. |
| **Next Gig AI** (`mobile/`, unbuilt) | Not hosted or submitted | Would require Apple/Google publisher accounts if ever submitted. | None in app. |
| **Agent team page** (`scripts/agent-board.mjs`) | Not hosted (local CLI script only) | Whoever runs the script. | GitHub CLI token (`gh api`); must have access to private estate repos or they show `unreadable`. |
| **Control room + CRM** | Floot (`aigovops.floot.app`) | **Two founders across 3 seats** (`founderSeats = 3`: one founder has two addresses, the other has one). | Google (Floot OAuth) **and** Microsoft login; backend uses `AiGovOps Control Room` GitHub App. Preview links currently read CRM (#119 F1). |

### Fewest sign-ins that would work

1. **Public users: 0 Foundation sign-ins.** Both Get To Yes and Next Gig AI remain completely
   accountless. Users who choose the `claude.ai` edition of Next Gig AI use their own Claude account
   with no Foundation involvement.
2. **Founders' daily workspace: 1 sign-in per founder (2 seats total, 1 provider).**
   - Today the Control Room maintains two OAuth providers (Google and Microsoft) and 3 founder seats
     for 2 people.
   - Moving to **one Foundation Microsoft 365 sign-in per founder (2 seats total)** matches the
     Office 365 tenant already used for Foundation mail/calendar metadata sync, removes the duplicate
     founder seat, and drops a second OAuth login flow to maintain. (If a founder strongly prefers
     Google on their phone, keep one Google sign-in per founder instead — the reduction is from 3
     seats / 2 providers to **2 seats / 1 provider**.)
   - Folding the agent team lanes into the Control Room eliminates any separate hosting or separate
     GitHub token for an agent team page: the Control Room's existing `AiGovOps Control Room` GitHub
     App already reads every estate repository.
3. **Occasional admin sign-ins that cannot be eliminated:**
   - **GitHub** (1 personal account per founder) for reviewing PRs with automated review findings,
     lifting holds and changing repository settings (`queue/WORK.md` requires GitHub for those).
   - **Apple Developer & Google Play Console** (organization accounts) for Get To Yes store
     submissions.
   - **Floot** (project owner account) for deploying Control Room branches and managing environment
     secrets.

## What to cut, merge or keep (ranked by value for effort)

Each actionable item below includes one proposed ticket (`Outcome`, `Where`, `Proof`). **None of
these tickets has been filed.** Items already covered by ticket #119 (PR #120) — such as fixing the
CRM preview-link read leak (F1), suggestion target checks (F2), unsubscribes (F3) and imports (G8) —
are not duplicated here.

### 1. Merge — Fold agent team lanes into the Control Room and drop the duplicate waiting list (Value: High · Effort: Medium)

Why: Removes the biggest overlap in the estate. Founders get one authenticated screen
(`aigovops.floot.app`) that shows both per-agent lanes (`working`, `ready`, `done this week`,
`toAssign`) and safe, CI-checked tap buttons, without hosting a second site or risking stale/unsafe
`Merge` recommendations from `scripts/agent-board.mjs`.

**Proposed ticket — task: add an Agents view to the Control Room and make `agent-board.mjs` lane-only**
- Outcome: the Control Room gains an authenticated **Agents** tab (reading `queue/agents.json` and
  open/recently-closed queue items via the existing `AiGovOps Control Room` GitHub App) showing each
  agent's `working`, `ready`, `blocked`, `open PRs` and `done this week` lanes plus `toAssign`,
  while all founder taps stay on the CI-checked Home and Approvals tabs. `scripts/agent-board.mjs`
  drops its duplicate `Merge`/`Start` waiting list (or labels it read-only summary only, never
  recommending Merge without checks) so `WORK.md`'s merge gate has one implementation.
- Where: control room (`mirror/crm-review` / Floot project `app/pages/`, `app/helpers/readEstate.tsx`)
  and `aigovops-foundation/aigovops` (`scripts/agent-board.mjs`, `test/agent-board.test.mjs`,
  `docs/agent-team.md`).
- Proof: Control Room specs show each active agent's lane and `toAssign` from mocked GitHub data,
  with non-founders getting 401/403 and no preview-link leak; `node --test test/agent-board.test.mjs`
  passes and confirms no red or review-flagged PR is labelled ready to merge.

### 2. Cut — Archive and remove the frozen `floot-app/` template from `next-gig-ai` `main` (Value: High · Effort: Low)

Why: `floot-app/` has been frozen since 2026-12-10, is missing 10+ major features (including the
locked `.nextgig` file, file safety checks, guided interview and feedback), is not built or tested
in CI, and models a hosted server with user accounts that the Foundation does not run. Removing it
from `main` (while keeping its commit history via a git tag) prevents anyone from deploying a stale,
unmaintained server copy under the Foundation's banner.

**Proposed ticket — task: archive `floot-app/` out of `next-gig-ai` `main`**
- Outcome: tag the current commit containing `floot-app/` (for example `archive/floot-app-2026-12`),
  remove `floot-app/` from `main`, and replace its mentions in `README.md` and `AGENTS.md` with a
  one-line note pointing to the archive tag and stating that the Foundation ships only the
  zero-server static build.
- Where: `aigovops-foundation/next-gig-ai` (`floot-app/`, `README.md`, `AGENTS.md`, `docs/`).
- Proof: `floot-app/` is absent from `main`, the archive tag resolves to the frozen snapshot, and
  `node scripts/build.mjs --check`, `node scripts/check-app.mjs` and the Playwright test suite pass.

### 3. Keep & align — Fix Next Gig AI's feedback email target and add optional community links (Value: High · Effort: Low)

Why: Fixes a live hand-off bug (general feedback emails currently target the security mailbox) and
closes Next Gig AI's missing links to the Substack newsletter, Foundation support and Get To Yes —
using the exact same zero-tracking, locally dismissible, browser-only pattern Get To Yes uses.

**Proposed ticket — task: route Next Gig AI email feedback off the security mailbox and add optional Foundation links**
- Outcome: point `FB_MAIL` in `src/app/views.js` at a dedicated Foundation feedback address (not the
  security mailbox, which stays in `SECURITY.md` only). Add optional, plain-URL, browser-only links
  in the footer/About area (with no tracking parameters and no feature gating) to the Substack
  newsletter (`https://aigovops.substack.com/`), Foundation support
  (`https://www.aigovops-foundation.com/support.html`) and Get To Yes.
- Where: `aigovops-foundation/next-gig-ai` (`src/app/views.js`, `src/index.html`, `src/content/`,
  `tests/privacy.mjs`).
- Proof: `node scripts/build.mjs --check`, `node scripts/check-app.mjs` and `tests/privacy.mjs` pass;
  a test confirms `connect-src 'none'` is unchanged, no outbound link carries query parameters, and
  the Send feedback email link no longer targets the security address.

### 4. Keep & align — Standardize Get To Yes feedback and surface Luma events (Value: Medium-high · Effort: Low)

Why: Moves Get To Yes feedback off individual founders' community mailboxes to one monitored
Foundation feedback channel plus an optional public GitHub issue link (matching Next Gig AI's
no-PII pattern), and surfaces `https://luma.com/aigovops` alongside the optional newsletter and
support offers rather than hiding it inside the learning catalog.

**Proposed ticket — task: route Get To Yes feedback to a shared channel and surface Foundation events**
- Outcome: replace individual founder mailbox addresses in Get To Yes's general/standards/privacy
  feedback links with the single monitored Foundation feedback address (once publisher-approved) and
  add an optional "Open a public GitHub issue (no personal data)" link in About. Surface the plain
  browser link to `https://luma.com/aigovops` in the About community links alongside Substack and
  Foundation support, plus a plain link to Next Gig AI.
- Where: `aigovops-foundation/community-ai-guide-app` (`src/standards-catalog.json`,
  `src/mobile-privacy-catalog.json`, `src/learning-resources.ts`, `src/community.ts`, `src/app.ts`,
  `tests/`).
- Proof: `npm run check` passes; CSP remains `connect-src 'none'`; unit tests confirm no personal
  data or query strings are attached to any outbound link and no general feedback link targets an
  individual founder's personal mailbox.

### 5. Cut — Remove or park the unbuilt `mobile/` Capacitor wrapper in `next-gig-ai` (Value: Medium · Effort: Low)

Why: `mobile/` has never been built or tested on a device, is already superseded by Add to Home
Screen + offline `next-gig.html`, carries Apple Guideline 4.2 rejection risk, and duplicates native
Capacitor upkeep already owned by Get To Yes.

**Proposed ticket — task: remove the unbuilt `mobile/` wrapper from `next-gig-ai`**
- Outcome: archive `mobile/` alongside the `floot-app/` tag (or under its own tag), remove `mobile/`
  and `scripts/check-mobile.mjs` from `main` and CI, and keep the README phone instructions focused
  on Add to Home Screen and offline `next-gig.html`.
- Where: `aigovops-foundation/next-gig-ai` (`mobile/`, `scripts/check-mobile.mjs`,
  `.github/workflows/ci.yml`, `README.md`, `AGENTS.md`).
- Proof: `node scripts/build.mjs --check`, `node scripts/check-app.mjs` and CI pass with no
  references to `mobile/` remaining in active workflows.

### 6. Merge — Link `crm:` record IDs inside the Control Room and retire `scripts/control-board.mjs` (Value: Medium · Effort: Medium)

Why: Completes the numeric `crm: person:42, deal:7` hand-off between public GitHub work and private
CRM records inside the founders-only Control Room, and retires the third overlapping waiting-list
script (`scripts/control-board.mjs` pushing to `Omni-Rapp-June-2026#502`) once the Control Room and
Fo's daily digest cover founder taps.

**Proposed ticket — task: resolve numeric `crm:` refs in the Control Room and retire `control-board.mjs`**
- Outcome: `readEstate.tsx` parses `crm: <kind>:<id>` lines from issue/PR bodies (numeric IDs only,
  ignoring any free text) and renders links to the corresponding CRM record inside the authenticated
  Control Room Home and Agents views; `scripts/control-board.mjs` is retired from scheduled runs once
  confirmed unused by Fo's daily text.
- Where: control room (`app/helpers/readEstate.tsx`, `app/components/BoardRow.tsx`) and
  `aigovops-foundation/aigovops` (`scripts/control-board.mjs`, `queue/WORK.md`, `docs/agent-team.md`).
- Proof: Control Room spec shows `crm: person:42` on a mocked issue renders a link to `/people/42`
  for a signed-in founder and drops any non-numeric text (for example `crm: person:Pat Example`);
  `npm test` and `node --test test/flow-doc.test.mjs` pass after updating `WORK.md`.

### 7. Simplify sign-in — Reduce Control Room auth to 1 Microsoft sign-in per founder (Value: Medium · Effort: Low)

Why: Cuts founder seats from 3 to 2 (1 per founder) and removes a duplicate OAuth provider, aligning
Control Room sign-in with the Foundation's Office 365 tenant already used for CRM metadata sync.

**Proposed ticket — task: consolidate Control Room founder sign-in to 2 seats on one provider**
- Outcome: set `founderSeats = 2` (one Foundation Microsoft 365 account per founder), migrate any
  `users.founder_key` mapping from the retired duplicate address, and remove the unused second OAuth
  login button from `SignInPanel` and `CrmShell` (after both founders confirm Microsoft sign-in on
  their phones).
- Where: control room (`app/helpers/founderSeats.tsx`, `app/components/SignInPanel.tsx`,
  `app/components/CrmShell.tsx`, `app/endpoints/auth/`).
- Proof: specs confirm two distinct founder Microsoft accounts sign in and tap successfully, a third
  account is refused by `founderSeats`, and `action_log` attributes every tap to the right founder.

### 8. Keep as-is (no merge or migration)

- **Get To Yes** (`community-ai-guide-app`) stays a standalone offline-first Capacitor native app
  (App Store / Google Play) plus offline web build. Its policy-pack engine, NoCloud storage and
  store-release gates are purpose-built and should not be merged with Next Gig AI.
- **Next Gig AI** (`next-gig-ai`) stays a standalone static GitHub Pages PWA, single-file
  `next-gig.html` download and optional `claude.ai` artifact. It should never gain a Foundation
  server or Foundation accounts.
- **GitHub Issues (`queue`) + `queue/agents.json` + `queue/WORK.md`** stay the vendor-neutral
  coordination bus between Devin, Claude, Fo and founders.
- **The Control Room + CRM (`aigovops.floot.app`)** stays the single private, authenticated founder
  workspace — after ticket #119's High findings (F1–F3) are resolved before loading real people.
