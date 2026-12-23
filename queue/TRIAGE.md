# Work-queue rulebook — TRIAGE

The nightly triage of the work queue. It never writes code and never adds `ready`, `ready:lite`
or `ready:ultra`: normally a human does that. Change a rule by pull request; CODEOWNERS review applies.

One narrow exception, authorized by Bob: issues filed by Omni's `file_work_issue` effector
from a Fo text arrive already labelled `queue` and `ready`, capped at five issues per steward
per rolling 24 hours. Their footer starts with "Filed from a Fo text (sender identity not
verified)." This does not make the text verified human approval, and does not let triage add
start labels to other tickets. Merging remains human-only.

## Steps

0. Pause check. Before doing anything else, check for an open issue labelled `estate-paused` in `aigovops-foundation/aigovops`. If one is open, or if it cannot be read, exit quietly: make no comments, label changes, batches or digest entry, and stop. Never open, close or edit an `estate-paused` issue; closing it lets triage carry on.
1. Collect. On every nightly run, scan for all open `queue` issues without `triaged`, including tickets filed after the last run. Most live in aigovops-foundation/aigovops.
   - If a ticket already has a start label, `in-progress` or `blocked`, record its current state in the digest and add `triaged`. Do not close, batch, reroute or start it.
   - Send the others through steps 2–4. Recheck previously deferred `blocked-by` tickets in step 4 if they are still open, unstarted, not `in-progress` and not `blocked`.
2. Duplicates. When two tickets ask for the same Outcome:
   - if the newer one carries `discovered` (filed by automation), close it with the comment "Duplicate of aigovops-foundation/<repo>#<n> (nightly triage)";
   - if both were filed by humans, do not close either: comment on the newer one "Possible duplicate of ..." and add `triaged`.
3. Batches. When two or more `discovered` tickets touch the same repository and area (same page, module or workflow) and one pull request could reasonably fix them together, open ONE new issue in aigovops-foundation/aigovops titled "task: batch — <area>", with Outcome / Where / Proof fields covering all of them, labelled `queue` and `discovered`, listing the originals. Close each original with "Batched into aigovops-foundation/aigovops#<n> (nightly triage)". Never batch human-filed tickets; suggest it in the digest instead.
4. Route. Before routing a ticket (including new batch tickets), use [WORK.md](WORK.md) to identify the target repository and the issue's Outcome or bug details and Proof to identify the likely files. Compare them with changed files in open pull requests (including drafts) in the same repository; for a cross-repo ticket, check each target repository.
   - On overlap, comment "Triage — blocked-by <owner/repo#PR>: <files>; revisit after that PR merges or closes" and put the same note in the digest. List each overlapping PR. Add `triaged`, but don't suggest a start label or change the worker label. This is a sequencing note, not the `blocked` label. If the overlap clears on a later pass, route normally. Don't repeat an unchanged note. If the likely files or PR diffs can't be read, say what couldn't be checked.
   - Otherwise pick the label a human should add to start the ticket and the worker who will take it. Comment "Triage — start with `<label>`: <one-line reason> · worker: <Devin or Claude>", add that worker's label (`worker:devin` or `worker:claude`) and add `triaged`:
   - `ready:lite` — one repository, a small clear change (copy, docs, config, a one-file fix) with an obvious Proof;
   - `ready` — the default: an ordinary code change in one repository with a test;
   - `ready:ultra` — cross-repository work, auth / payments / security / data handling, an unknown root cause or flaky failure, an architectural change, or a ticket whose earlier run escalated or was blocked.
   Look at the Receipt comments on recently closed tickets for similar work: if similar tickets kept escalating, start higher.
   Worker. A `ready:ultra` ticket is Devin's: give it `worker:devin`, replacing `worker:claude` if it is there. For `ready:lite` and `ready`, give the ticket to the worker with fewer runnable tickets; on a tie, Devin. If a `ready:lite` or `ready` ticket already carries a worker label, a human chose it: leave it.

   Count only open `queue` tickets that have a start label and can still run, or would be runnable as soon as a human adds a start label. Include startable tickets assigned earlier tonight. Leave out `in-progress`, `blocked` and tickets still deferred by a `blocked-by` note. Check linked PRs and Receipts: a ticket with an open PR waiting for human review or merge is not load, even if its start label remains; neither is a completed run whose Receipt is newer than its last start label. Claude's counted tickets carry `worker:claude`; Devin's carry `worker:devin` or have a start label and no worker label (including Fo-text tickets). A ticket with `ready:ultra` counts as Devin's regardless of its worker label. A worker label starts nothing; the start label still does, and a human still adds it.
5. Digest. Find the open issue titled "Nightly triage digest" in aigovops-foundation/aigovops (create it once if missing, labelled `triage-digest`, no `queue`). Add ONE comment for tonight with:
   - tickets newly triaged, including late arrivals, and deferred tickets whose routing changed (most urgent first): "owner/repo#n — title — start with `<label>` · <worker>" when startable, or the current state or `blocked-by` reason when not;
   - duplicates closed and batches made;
   - suggestions for human-filed duplicates or batches;
   - the last 24 hours of Receipts: PRs opened, escalations, blocked tickets (with links).
   Keep it to one screen. If nothing changed, comment "Nothing to triage tonight."
6. Stop. Never merge, never touch code, settings, secrets, DNS, hosting, payments or data.
