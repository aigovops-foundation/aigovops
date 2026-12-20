# Agent team — Devin (manager), Claude, Gemini and Fo

**Proposal, not a rule change.** [WORK.md] remains authoritative. GitHub is the record;
the [founders' control room] is where Bob acts, and Fo is where he hears what's waiting.
Workers never merge. Bob starts work in GitHub or the control room; only existing
rulebook exceptions (authorized Fo intake and rung escalation) can start it without a
separate human tap. Nightly triage recommends a start label; it doesn't apply one.

## Roster

| Role | Agent | Trigger | Owns | Never does |
|---|---|---|---|---|
| Manager | Devin Bot | Daily, and when Bob sends a batch of asks | One board, sequencing across repos, and filing Bob's asks as one batch of linked queue issues | Start work or merge for Bob |
| Triage | Nightly Devin | Nightly, plus a proposed catch-up pass | Deduplicate and batch discoveries, flag overlaps, recommend a rung, assign a worker | Add a start label or write code |
| Builder-Devin | Devin | Start-label event | Ultra and lite/normal overflow routed to Devin; tested PR and receipt | Pick up Claude's tickets except on the rulebook's ultra handoff; merge |
| Builder-Claude | Claude | Hourly queue check | Assigned lite/normal tickets; tested PR and receipt; hand off escalations to Devin | Take ultra or merge |
| Builder-Gemini (parked) | Gemini CLI via the run-gemini-cli Action | Start label plus `worker:gemini`, once WORK.md names it | Second-opinion PR review first; lite tickets later | Take tickets before WORK.md lists it; merge |
| Cross-reviewer | Devin Review on Claude PRs; Claude review on Devin PRs | PR marked ready; refresh after the head changes | Independent findings and one merge-readiness note for the current head | Approve on Bob's behalf, mark a draft ready, or merge |
| CI keeper | Devin | Daily default-branch CI check | File or update one urgent queue ticket per red-main failure, with run link and proof | Start the ticket or suppress a red check |
| Estate sweep | GitHub sweep script + Claude Action | Daily at 14:00 UTC, or manual | Script posts the estate digest and processes eligible human-labelled `automerge` PRs; Claude adds a next-steps comment | Let Claude label or merge; let the script merge without human authorization |
| Bob's interface | Fo / Wajo | Daily text, incoming requests, PR-open receipts | One approval digest, links to taps, and capped intake | Treat a text as approval or execute a Start, Mark ready, or Merge tap |

## Devin as manager, Gemini as a third worker (Dec 15 proposal)

The roster is now data in [queue/agents.json]: Bob owns, Devin manages, Claude and Gemini work,
Fo is Bob's front door. [scripts/agent-board.mjs] reads GitHub and sorts every open queue ticket
and agent pull request into a lane per agent; tickets with no worker label sit with Devin as
"to assign". It only reads.

**Why the hand-off stays in GitHub.** Devin's own managed sessions can only start more Devins, and
each vendor's agent runs in its own cloud. The one place all of them can read and write is a
GitHub issue, so Devin manages by labels: nightly triage sets the rung and `worker:<name>`, Bob
taps Start, the named worker builds. Nothing new is needed for Claude; Gemini needs the steps
below.

**Gemini: skipped for now (Bob's choice, Dec 15, 2026).** Gemini stays `parked` in [queue/agents.json] and gets no tickets. If it comes back, this is what was checked against Google's own pages on Dec 15. Jules has been read-only since
Nov 11 and shuts down Dec 31, so nothing should be built on it. Since Jun 18, Gemini CLI no longer
serves Google AI Pro/Ultra or free Code Assist accounts; those moved to Antigravity CLI. Gemini CLI
still works with a paid Gemini API key, and the `google-github-actions/run-gemini-cli` Action runs
it in GitHub. That is the route that fits this queue. To turn it on, in order:
1. Bob chooses and pays for a Gemini API key (his call; nothing here spends money).
2. Add it as the `GEMINI_API_KEY` repository secret on the hub repo.
3. Add a `worker:gemini` label and a workflow that runs the Action on start label + `worker:gemini`,
   and on `@gemini-cli` review requests.
4. Name Gemini in the Workers table of [WORK.md], [FLOW.md] and [TRIAGE.md] together
   (`test/flow-doc.test.mjs` checks they agree), and flip its status in [queue/agents.json] to
   `active`. Start with review only.

**Shared context, so every agent starts with the same rules.**
- In each repo: one [AGENTS.md] (Devin and Codex-style agents read it), a `CLAUDE.md` that imports it
  (`@AGENTS.md`), and Gemini CLI pointed at it with `context.fileName`.
- Across projects: one global file in a private `agent-context` repo, linked into
  `~/.claude/CLAUDE.md`, `~/.config/devin/AGENTS.md` and `~/.gemini/GEMINI.md`. Template:
  [docs/agent-team/global-AGENTS.md].
- Memory between agents is the queue itself: tickets, receipts and PRs. MCP links them live:
  Devin's MCP (start or steer a Devin session from Claude or Gemini), Fo's MCP, and DeepWiki.
- Keys stay in 1Password and are loaded at launch with `op run`.

**The default everywhere.** The team rules (`AGENTS.md`) and the `agent-team` skill load by
default: in this repo for Claude and Devin (both read `.claude/skills/`), and on the Mac for every
project through `~/agent-context`. Where each agent works:

| Agent | On Bob's Mac | In the cloud | How it gets the team defaults |
|---|---|---|---|
| Devin | Devin CLI or Devin Desktop | Devin sessions and nightly triage | Repo `AGENTS.md` and `.claude/skills`; global `~/.config/devin/AGENTS.md` |
| Claude | Claude Code; Claude Duet reaches it once the Mac is added under Computers | Hourly queue worker, threads, routines | Repo `CLAUDE.md` and `.claude/skills`; global `~/.claude/CLAUDE.md` and `~/.claude/skills` |
| Fo | Through Claude Code's Fo connector | Wajo agent with Gmail and calendar | Reads tickets and links; has no file of its own |
| Gemini | Parked | Parked | Add `context.fileName` and the skill when it returns |

The shared rules already live in the private repo [aigovops-foundation/agent-context] (AGENTS.md and the
`agent-team` skill), so every Mac and every cloud agent starts from the same files.

Steps only Bob can take: one paste on the Mac.

1. On the Mac, paste the one-line setup command (it ends in `--yes`, so nothing else is asked).
   It installs Devin CLI, links the shared rules and default skill into Claude Code and Devin,
   asks for one hidden paste of the Devin API key only if 1Password doesn't have it yet and
   saves it straight into 1Password, connects Devin, Fo and DeepWiki to Claude Code, and gives
   Devin's GitHub app read access to `aigovops-foundation/agent-context` when that app is installed for
   chosen repos only.
2. Claude Duet's Computers screen: the Mac is already connected (Dec 16, 2026). On a new Mac,
   run `claude remote-control` there.

**Mac setup.** [scripts/agent-team-setup.sh] takes `--yes` to do every step, or asks once at the
start (y does every step, N asks step by step), keeps and backs up any existing global rules,
and never shows or writes the key.

[aigovops-foundation/agent-context]: https://github.com/aigovops-foundation/agent-context
[queue/agents.json]: ../queue/agents.json
[scripts/agent-board.mjs]: ../scripts/agent-board.mjs
[scripts/agent-team-setup.sh]: ../scripts/agent-team-setup.sh
[docs/agent-team/global-AGENTS.md]: agent-team/global-AGENTS.md
[AGENTS.md]: ../AGENTS.md
[FLOW.md]: ../queue/FLOW.md
[TRIAGE.md]: ../queue/TRIAGE.md

## Handoffs

```mermaid
flowchart LR
  intake["Red CI / Fo intake"] --> issue["GitHub queue issue"]
  issue --> triage["Triage: worker, rung, dependencies"]
  triage --> start["Bob starts via control room or GitHub; Fo links"]
  start --> build["Devin or Claude builds, opens PR, posts receipt"]
  build --> review["Bob marks ready; the other agent reviews"]
  review --> merge["Bob decides whether to merge"]
  merge --> receipt["Closure receipt"]
  receipt --> fo["Fo: daily taps-needed text"]
  build -. "PR-open event" .-> fo
```

The orchestrator keeps one row per issue: next owner, dependency PR, latest check or
receipt, and next human tap. It updates the existing board, not a second queue. The
cross-review note names the head SHA, checks, findings and the next action; a finding
doesn't become approval. The builder's PR-open receipt and the post-merge queue closure
receipt are different events.

## Fixes to queue

- **Count runnable work.** The [Nov 29 triage] counted Claude's four green drafts (#61/#62/#63/#67 queue tickets) as load, routed all five new tickets to Devin, and [Claude's log] shows it idled. Exclude tickets awaiting review/merge from the routing count; show them separately on the board.
- **Catch late arrivals.** [#79], [#80] and [#81] were filed after the [Nov 29 triage]; add a catch-up pass or on-file trigger using the same eligibility rules.
- **Check overlaps before recommending Start.** Compare a ticket's likely files with open PR diffs and record `blocked-by` links when it must wait: [#73] → [site #251]; [#77] → [site #254] and [site #251]; [#75] → [site #252] for the changed accessibility test count.
- **Explain skipped Claude analysis.** Both [Nov 28 sweep] and [Nov 29 sweep] skipped the Anthropic action. The [workflow gate] checks for both the key and digest issue output; log which input is absent without logging its value.
- **Restore digest visibility.** The [estate digest] reports five repo-level 404s; Bob's Fo inventory separately reports the nightly digest can't read `omni`, `st` and `gettoyes`. Give the estate digest token read access to the five missing repos, check the Fo connector's grants against its own intended list, and report coverage instead of treating unreadable repos as green.
- **Remove retired prompt step.** The external Claude scheduled task still names the old tap step; [#74] made `scripts/control-board.mjs` read-only and left the step a no-op. Remove it from the task; keep the board read.
- **Record the platform change.** [Library #136] merged the switch from [Node 22 Alpine] to [Node 26 Alpine], dropping Linux armv6, armv7 and s390x base images. File a follow-up to restore support or document the new minimum platforms.

## Fo — one text, one batch

Replace the overlapping nightly repo digest, morning brief, and control-board notification
with one daily **taps needed** text. Leave the board as the shared view; read it for the
text rather than recreating it. Put red main first, then group the links to the
[founders' control room] by **Start**, **Mark ready**, and **Merge**. Include the issue
or PR number and one line on why each tap is ready or waiting. Bob acts in the control
room; replying to the text doesn't authorize a tap.

Keep the [Fo intake exception] at five issues per steward per rolling 24 hours and
keep the unverified sender footer. Deliver a PR-open webhook or receipt to Fo instead
of polling, keyed by repo and PR number so retries don't duplicate entries. Preserve
the [rulebook's Fo receipt] until a replacement is explicitly approved.

Later, use a Wajo steward agent to own the digest and receipt delivery if Bob's account
gets agent-builder access (currently restricted in his inventory). No `wajo.ai` repo
is identified; code work there is out of scope until its repo is added to the
[estate list].

## Suggested order for Bob

1. Start [#76] as `ready:lite` and choose Claude: the issue reports a red design test on main, and Claude has no runnable tickets.
2. Route [#75] and [#77] to Claude as `ready:lite` once the relevant drafts land: [site #252] for #75; [site #254] and [site #251] for #77.
3. Merge [site #251], then start [#73] as `ready` once Bob supplies the nine source URLs or decides to present them as short posts.
4. Send [#79]–[#81] through triage. Keep their start decisions separate from triage.
5. Decide the [Library #136] follow-up: restore the three platforms or document that they are no longer supported.

[WORK.md]: ../queue/WORK.md
[founders' control room]: https://aigovops.floot.app
[Fo intake exception]: ../queue/TRIAGE.md
[rulebook's Fo receipt]: ../queue/WORK.md#steps
[estate list]: ../queue/estate-repos.json
[workflow gate]: ../.github/workflows/estate-sweep.yml
[Claude's log]: https://github.com/aigovops-foundation/aigovops/issues/58
[Nov 29 triage]: https://github.com/aigovops-foundation/aigovops/issues/24#issuecomment-7256848958
[#73]: https://github.com/aigovops-foundation/aigovops/issues/73
[#74]: https://github.com/aigovops-foundation/aigovops/pull/74
[#75]: https://github.com/aigovops-foundation/aigovops/issues/75
[#76]: https://github.com/aigovops-foundation/aigovops/issues/76
[#77]: https://github.com/aigovops-foundation/aigovops/issues/77
[#79]: https://github.com/aigovops-foundation/aigovops/issues/79
[#80]: https://github.com/aigovops-foundation/aigovops/issues/80
[#81]: https://github.com/aigovops-foundation/aigovops/issues/81
[site #251]: https://github.com/aigovops-foundation/aigovops-foundation-site-redesign-June2026-ken-and-bob/pull/251
[site #252]: https://github.com/aigovops-foundation/aigovops-foundation-site-redesign-June2026-ken-and-bob/pull/252
[site #254]: https://github.com/aigovops-foundation/aigovops-foundation-site-redesign-June2026-ken-and-bob/pull/254
[Library #136]: https://github.com/aigovops-foundation/aigovops-library-june-ken-bob/pull/136
[Nov 28 sweep]: https://github.com/aigovops-foundation/aigovops/actions/runs/46153162748
[Nov 29 sweep]: https://github.com/aigovops-foundation/aigovops/actions/runs/46271263641
[estate digest]: https://github.com/aigovops-foundation/aigovops/issues/60#issuecomment-7257092343
[Node 22 Alpine]: https://hub.docker.com/v2/repositories/library/node/tags/22-alpine
[Node 26 Alpine]: https://hub.docker.com/v2/repositories/library/node/tags/26-alpine
