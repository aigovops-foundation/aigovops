#!/usr/bin/env node
// The control board: one read of what is waiting on a person across the estate, as data for the
// founders' control page, and the small set of taps a founder may make on that page that a worker
// then carries out. The rules are queue/WORK.md, "Taps from the control page"; where this file and
// that section disagree, the section wins.
//
// Reading. For every repository in queue/estate-repos.json that this run may write to, the open
// pull requests are sorted into: ready to merge, agent drafts with green checks, green and waiting
// on an approval. Open `queue` tickets with no start label are listed with the label and worker the
// nightly triage suggested. Each repository's default branch is reported green, red or running.
// Unknown is not green: a pull request whose checks or reviews cannot be read is in no group.
//
// Tapping. A tap is a record a founder made on the control page: merge this pull request, mark this
// agent draft ready, start this ticket, or file this note as a ticket. --apply carries out the taps
// it is handed, and only when ALL of these hold: queue/WORK.md has the section named above; the tap
// is less than a day old; its target passes every line of that section, read fresh from GitHub; and
// for a merge, the head commit is still the one the founder saw (the merge pins it, so a later push
// loses the race instead of merging unseen code). A tap that fails a line is refused with the
// reason, never worked around. No tap can change a setting, a secret, a branch rule or a hold.
//
// Usage: node scripts/control-board.mjs [--json <file>] [--markdown <file>]
//          [--asks <file> --results <file> [--apply]]
// GitHub is read and written through `gh api`, the cloud worker's authenticated route; this file
// never sees a token.

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CONFIG_PATH = join(ROOT, "queue", "estate-repos.json");
export const RULEBOOK_PATH = join(ROOT, "queue", "WORK.md");
export const TAPS_HEADING = "## Taps from the control page";

const GREEN = new Set(["success", "skipped", "neutral"]);
const RED_CI = new Set(["failure", "timed_out", "startup_failure", "action_required"]);
const START_LABELS = { lite: "ready:lite", normal: "ready", ultra: "ready:ultra" };
const WORKER_LABELS = { claude: "worker:claude", devin: "worker:devin" };
const NOT_WAITING = ["ready", "ready:lite", "ready:ultra", "in-progress", "blocked"];
const REVIEW_BOTS = new Set(["devin-ai-integration[bot]", "copilot-pull-request-reviewer[bot]"]);
const AGENT_BRANCH = /^(claude|devin)\//;
const NOTE_REPO = "aigovops-foundation/Omni-Rapp-June-2026";
const HOUR = 60 * 60 * 1000;
export const TAP_MAX_AGE = 24 * HOUR;
export const MAX_TAPS_PER_RUN = 10;
const LOCK_FRESH = 30 * 60 * 1000;

export function loadConfig(path = CONFIG_PATH) {
  return JSON.parse(readFileSync(path, "utf8"));
}

// `gh api`, as { status, data }. A refusal keeps its HTTP status so callers can tell 404 from 403.
export function ghCli(method, path, body) {
  const args = ["api", "-X", method, path.replace(/^\//, "")];
  if (body) args.push("--input", "-");
  const run = spawnSync("gh", args, { input: body ? JSON.stringify(body) : undefined, encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024 });
  const parse = (text) => { try { return text ? JSON.parse(text) : null; } catch { return null; } };
  if (run.status === 0) return { status: 200, data: parse(run.stdout) };
  const code = /HTTP (\d{3})/.exec(run.stderr || "");
  return { status: code ? Number(code[1]) : 0, data: parse(run.stdout) || { message: (run.stderr || "").slice(0, 200) } };
}

const labelNames = (item) => (item.labels || []).map((l) => (typeof l === "string" ? l : l.name));
const shortName = (full) => full.split("/")[1];
export const tapKey = (action, repo, number) => `${action}-${shortName(repo)}-${number}`.replace(/[^A-Za-z0-9-]/g, "-");

// A hold, read more widely than Merging reads it: for a tap, the word anywhere in the title counts
// ("... (hold for library approval)"), and so do WIP and "do not merge". A person lifts a hold.
export function isHeld(item, config) {
  const title = item.title || "";
  return /\b(hold|wip)\b/i.test(title) || /merge at cutover|do not merge|don't merge/i.test(title)
    || labelNames(item).some((l) => (config.holdLabels || []).includes(l));
}

// The checks on one commit: check runs plus the newest commit status of each context.
export function checksState(checkRuns = [], statuses = []) {
  const latest = new Map();
  for (const s of statuses) {
    const prev = latest.get(s.context);
    if (!prev || s.created_at > prev.created_at) latest.set(s.context, s);
  }
  const total = checkRuns.length + latest.size;
  const running = checkRuns.filter((c) => c.status !== "completed").map((c) => c.name);
  const red = checkRuns.filter((c) => c.status === "completed" && !GREEN.has(c.conclusion)).map((c) => c.name);
  for (const s of latest.values()) {
    if (s.state === "pending") running.push(s.context);
    else if (s.state !== "success") red.push(s.context);
  }
  const state = total === 0 ? "none" : red.length ? "red" : running.length ? "running" : "green";
  return { state, total, done: total - running.length - red.length, red, running };
}

// The default branch: the newest run of each workflow. Dependabot's own update jobs ("dynamic")
// report the default branch too and are not its CI.
export function mainState(runs = []) {
  const newest = new Map();
  for (const r of runs) if (r.event !== "dynamic" && !newest.has(r.name)) newest.set(r.name, r);
  const red = [...newest.values()].filter((r) => r.status === "completed" && RED_CI.has(r.conclusion)).map((r) => r.name);
  const running = [...newest.values()].some((r) => r.status !== "completed");
  return { main: newest.size === 0 ? "none" : red.length ? "red" : running ? "running" : "green", red: red.slice(0, 4) };
}

// What the automated reviewers left for a person to read. Hidden flags count: a reviewer that says
// it found something it did not post has still found something.
export function reviewState(reviews = [], comments = []) {
  const posted = comments.filter((c) => REVIEW_BOTS.has(c.user?.login) && !c.in_reply_to_id).length;
  const last = reviews.filter((r) => REVIEW_BOTS.has(r.user?.login) && r.body).at(-1);
  const hidden = Number(/(\d+) flags? not posted/i.exec(last?.body || "")?.[1] || 0);
  const requested = new Map();
  for (const r of reviews) {
    if (!r.user || r.state === "COMMENTED" || r.state === "PENDING") continue;
    requested.set(r.user.login, r.state);
  }
  const changes = [...requested].filter(([, s]) => s === "CHANGES_REQUESTED").map(([u]) => u);
  return { toRead: posted + hidden, changes, reviewed: Boolean(last) };
}

const isAgentPull = (pr) => pr.user?.login === "devin-ai-integration[bot]" || AGENT_BRANCH.test(pr.head?.ref || "");
const authorName = (pr) => pr.user?.login === "devin-ai-integration[bot]" || /^devin\//.test(pr.head?.ref || "") ? "Devin"
  : /^claude\//.test(pr.head?.ref || "") ? "Claude" : pr.user?.login || "";

// Sort one open pull request into a group, or null when it is not waiting on a person. Pure.
export function classifyPull({ pr, defaultBranch, checks, review, config }) {
  if (pr.state !== "open" || pr.base?.ref !== defaultBranch) return null;
  if (isHeld(pr, config)) return { group: "held" };
  if (checks.state !== "green") return checks.state === "red" ? { group: "red" } : null;
  const count = `checks ${checks.done}/${checks.total}`;
  if (pr.draft) return isAgentPull(pr) ? { group: "drafts", action: "ready", fact: count } : null;
  if (review.changes.length) return null;
  if (pr.mergeable_state === "blocked") {
    const asked = (pr.requested_reviewers || []).map((u) => u.login);
    return { group: "approval", fact: asked.length ? `asked: ${asked.join(", ")}` : "needs an approving review" };
  }
  if (pr.mergeable_state !== "clean") return null;
  if (review.toRead) {
    return { group: "merge", fact: `${count} · review left ${review.toRead} to read: merge on GitHub once you have` };
  }
  return { group: "merge", action: "merge", fact: `${count} · ${review.reviewed ? "review clean" : "no automated review"}` };
}

// The start label and worker the nightly triage suggested, from its comment and the ticket's labels.
export function triageSuggestion(issue, comments = []) {
  const body = comments.filter((c) => /^Triage\b/.test(c.body || "")).at(-1)?.body || "";
  const label = /start with `(ready(?::lite|:ultra)?)`/.exec(body)?.[1];
  const rung = Object.keys(START_LABELS).find((r) => START_LABELS[r] === label) || null;
  const labels = labelNames(issue);
  let worker = labels.includes("worker:claude") ? "claude" : labels.includes("worker:devin") ? "devin" : null;
  if (!worker) worker = /worker:\s*Claude/i.test(body) ? "claude" : /worker:\s*Devin/i.test(body) ? "devin" : null;
  if (rung === "ultra") worker = "devin";
  return { rung, worker };
}

const GROUPS = [
  ["merge", "Ready to merge"],
  ["drafts", "Agent drafts with green checks"],
  ["approval", "Green, waiting on an approval"],
  ["start", "Waiting for a start label"],
  ["blocked", "Blocked, needs a decision"],
];

async function readPull(gh, full, pr) {
  const [detail, runs, statuses, reviews, comments] = await Promise.all([
    gh("GET", `/repos/${full}/pulls/${pr.number}`),
    gh("GET", `/repos/${full}/commits/${pr.head.sha}/check-runs?per_page=100`),
    gh("GET", `/repos/${full}/commits/${pr.head.sha}/statuses?per_page=100`),
    gh("GET", `/repos/${full}/pulls/${pr.number}/reviews?per_page=100`),
    gh("GET", `/repos/${full}/pulls/${pr.number}/comments?per_page=100`),
  ]);
  if ([detail, runs, statuses, reviews, comments].some((r) => r.status !== 200)) return null;
  return { pr: detail.data, checks: checksState(runs.data.check_runs || [], statuses.data),
    review: reviewState(reviews.data, comments.data) };
}

// One read of the estate. `gh` is injectable so tests never touch the network.
export async function buildBoard({ gh, config, now = Date.now(), tapsOn = false, maxPulls = 80 }) {
  const items = Object.fromEntries(GROUPS.map(([id]) => [id, []]));
  const estate = [];
  const reachable = new Set();
  const counts = { held: 0, redPulls: 0, unreachablePulls: 0, pullsRead: 0, pullsSkipped: 0 };

  for (const full of config.repos) {
    const meta = await gh("GET", `/repos/${full}`);
    if (meta.status !== 200 || !meta.data.permissions?.push || meta.data.archived) continue;
    reachable.add(full);
    const branch = meta.data.default_branch;
    const row = { repo: full, private: Boolean(meta.data.private), main: "none", red: [], openPulls: 0 };
    const runs = await gh("GET", `/repos/${full}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=40`);
    if (runs.status === 200) Object.assign(row, mainState(runs.data.workflow_runs || []));
    const pulls = await gh("GET", `/repos/${full}/pulls?state=open&per_page=100`);
    if (pulls.status === 200) {
      row.openPulls = pulls.data.length;
      for (const listed of pulls.data) {
        if (counts.pullsRead >= maxPulls) { counts.pullsSkipped += 1; continue; }
        counts.pullsRead += 1;
        const read = await readPull(gh, full, listed);
        if (!read) continue;
        const verdict = classifyPull({ ...read, defaultBranch: branch, config });
        if (!verdict) continue;
        if (verdict.group === "held") { counts.held += 1; continue; }
        if (verdict.group === "red") { counts.redPulls += 1; continue; }
        items[verdict.group].push({ key: tapKey(verdict.action || "open", full, listed.number), kind: "pull", repo: full,
          number: listed.number, title: (listed.title || "").slice(0, 90), fact: verdict.fact,
          action: verdict.action || null, by: authorName(listed),
          ...(verdict.action === "merge" ? { head: read.pr.head.sha } : {}) });
      }
    }
    estate.push(row);
  }

  const org = "aigovops-foundation";
  const open = await gh("GET", `/search/issues?q=${encodeURIComponent(`is:open is:issue org:${org} label:queue`)}&per_page=100`);
  for (const issue of open.status === 200 ? open.data.items || [] : []) {
    const full = issue.repository_url.split("/").slice(-2).join("/");
    const labels = labelNames(issue);
    const base = { kind: "issue", repo: full, number: issue.number, title: (issue.title || "").slice(0, 90) };
    if (labels.includes("blocked")) {
      items.blocked.push({ ...base, key: tapKey("open", full, issue.number), fact: "a person decides", action: null });
      continue;
    }
    if (labels.some((l) => NOT_WAITING.includes(l))) continue;
    let suggestion = { rung: null, worker: null };
    if (reachable.has(full)) {
      const comments = await gh("GET", `/repos/${full}/issues/${issue.number}/comments?per_page=100`);
      if (comments.status === 200) suggestion = triageSuggestion(issue, comments.data);
    }
    const can = reachable.has(full) && suggestion.rung;
    items.start.push({ ...base, key: tapKey("start", full, issue.number), action: can ? "start" : null,
      rung: suggestion.rung, worker: suggestion.worker,
      fact: !reachable.has(full) ? "this run cannot reach the repository" : suggestion.rung
        ? `triage suggests ${START_LABELS[suggestion.rung]}` : "not triaged yet" });
  }

  const everyPull = await gh("GET", `/search/issues?q=${encodeURIComponent(`is:pr is:open org:${org} archived:false`)}&per_page=100`);
  if (everyPull.status === 200) {
    counts.unreachablePulls = (everyPull.data.items || [])
      .filter((p) => !reachable.has(p.repository_url.split("/").slice(-2).join("/"))).length;
  }

  return { v: 1, writtenAt: new Date(now).toISOString(), tapsOn,
    groups: GROUPS.map(([id, title]) => ({ id, title, items: items[id] })), estate, counts };
}

// The same list as text, numbered straight through, for the taps issue and a phone notification.
export function renderTaps(board, stamp) {
  const lines = [];
  let n = 0;
  for (const group of board.groups) {
    if (!group.items.length) continue;
    lines.push(`**${group.title}**`);
    for (const item of group.items) lines.push(`${++n}. ${item.repo}#${item.number} ${item.title.slice(0, 70)} (${item.fact})`);
    lines.push("");
  }
  if (!n) lines.push("Nothing is waiting on a person.", "");
  lines.push(`${board.counts.unreachablePulls} open pull request(s) are in repositories this run cannot reach.`);
  lines.push(`Written ${stamp} by the Claude worker.`);
  const size = (id) => board.groups.find((g) => g.id === id)?.items.length || 0;
  return { markdown: lines.join("\n"), numbered: n,
    summary: `Taps: ${size("merge")} to merge, ${size("drafts")} agent drafts, ${size("start")} to start, ${size("approval") + size("blocked")} waiting on an approval or a decision.` };
}

export function tapsAreOn(rulebookPath = RULEBOOK_PATH) {
  return existsSync(rulebookPath) && readFileSync(rulebookPath, "utf8").split("\n").some((l) => l.trim() === TAPS_HEADING);
}

// Every waiting tap in the documents the page wrote, oldest first. One document per person: the
// page's own rules let only its owner and its Editors write there, each under their own id.
export function waitingTaps(docs) {
  const out = [];
  for (const doc of Array.isArray(docs) ? docs : []) {
    const who = String(doc.id ?? doc.path ?? "").split("/").at(-1);
    const taps = doc.data?.items ?? doc.items ?? {};
    for (const [key, tap] of Object.entries(taps)) {
      if (tap && typeof tap === "object" && tap.status === "waiting") out.push({ who, key, ...tap });
    }
  }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

const refuse = (note) => ({ ok: false, note });

// Decide one merge tap against what GitHub says now. Pure: every input is already fetched.
export function evaluateMergeTap({ tap, pr, defaultBranch, checks, review, config }) {
  if (!pr || pr.state !== "open") return refuse("the pull request is not open");
  if (pr.base?.ref !== defaultBranch) return refuse("it does not target the default branch");
  if (pr.draft) return refuse("it is a draft: tap Mark ready first");
  if (isHeld(pr, config)) return refuse("it is on hold: a person lifts a hold on GitHub");
  if (pr.head?.sha !== tap.head) return refuse("it changed after you tapped: look again and tap again");
  if (checks.state !== "green") return refuse(`its checks are ${checks.state === "none" ? "missing" : checks.state}`);
  if (review.changes.length) return refuse("a review requests changes");
  if (review.toRead) return refuse(`the automated review left ${review.toRead} to read: merge on GitHub once you have`);
  if (pr.mergeable_state !== "clean") return refuse(`GitHub reports it ${pr.mergeable_state ?? "unknown"}, not clean`);
  return { ok: true };
}

export function evaluateReadyTap({ pr, defaultBranch, checks, config }) {
  if (!pr || pr.state !== "open") return refuse("the pull request is not open");
  if (!pr.draft) return refuse("it is already marked ready");
  if (pr.base?.ref !== defaultBranch) return refuse("it does not target the default branch");
  if (!isAgentPull(pr)) return refuse("it is not an agent's draft");
  if (isHeld(pr, config)) return refuse("it is on hold");
  if (checks.state !== "green") return refuse(`its checks are ${checks.state === "none" ? "missing" : checks.state}`);
  return { ok: true };
}

// A start tap names a rung and a worker. Ultra runs are Devin's, whatever was tapped.
export function evaluateStartTap({ tap, issue }) {
  if (!issue || issue.state !== "open" || issue.pull_request) return refuse("the ticket is not open");
  const labels = labelNames(issue);
  if (!labels.includes("queue")) return refuse("it is not a queue ticket");
  const busy = labels.filter((l) => NOT_WAITING.includes(l));
  if (busy.length) return refuse(`it already carries ${busy.join(", ")}`);
  if (!START_LABELS[tap.rung]) return refuse("the tap names no rung");
  const worker = tap.rung === "ultra" ? "devin" : tap.worker;
  if (!WORKER_LABELS[worker]) return refuse("the tap names no worker");
  return { ok: true, worker, start: START_LABELS[tap.rung], add: WORKER_LABELS[worker],
    remove: Object.values(WORKER_LABELS).filter((l) => l !== WORKER_LABELS[worker] && labels.includes(l)) };
}

// One agent merges at a time (queue/WORK.md, Merging). True when this run holds the lock.
async function takeMergeLock(gh, hub, now, settle) {
  const list = () => gh("GET", `/repos/${hub}/issues?state=open&labels=merge-lock&per_page=20`);
  const before = await list();
  if (before.status !== 200) return { held: false, note: "could not read the merge lock" };
  for (const lock of before.data) {
    if (now - Date.parse(lock.updated_at) < LOCK_FRESH) return { held: false, note: "another agent is merging: try again in half an hour" };
    await gh("PATCH", `/repos/${hub}/issues/${lock.number}`, { state: "closed" });
  }
  const mine = await gh("POST", `/repos/${hub}/issues`, { title: "Merge run: Claude worker (control page taps)",
    labels: ["merge-lock"], body: "Open while the Claude worker carries out merge taps from the control page." });
  if (mine.status !== 200) return { held: false, note: "could not open the merge lock" };
  await new Promise((done) => setTimeout(done, settle));
  const after = await list();
  const first = after.status === 200 ? Math.min(...after.data.map((l) => l.number)) : mine.data.number;
  if (first < mine.data.number) {
    await gh("PATCH", `/repos/${hub}/issues/${mine.data.number}`, { state: "closed" });
    return { held: false, note: "another agent took the merge lock first" };
  }
  return { held: true, number: mine.data.number };
}

// Carry out the waiting taps. Returns one result per tap; nothing is retried and nothing is forced.
export async function applyTaps({ gh, config, docs, now = Date.now(), on = false, hub = config.digestRepo, lockSettle = 8000 }) {
  const results = [];
  const done = (tap, status, note) => results.push({ who: tap.who, key: tap.key, status, note, at: new Date(now).toISOString() });
  const taps = waitingTaps(docs);
  const todo = taps.slice(0, MAX_TAPS_PER_RUN);
  let lock = null;
  const reach = new Map();
  const reachable = async (full) => {
    if (!reach.has(full)) {
      const meta = await gh("GET", `/repos/${full}`);
      reach.set(full, meta.status === 200 && meta.data.permissions?.push && !meta.data.archived ? meta.data : null);
    }
    return reach.get(full);
  };

  for (const tap of todo) {
    if (!on) { done(tap, "refused", "taps are off: queue/WORK.md has no section for them yet"); continue; }
    if (!(now - Date.parse(tap.at) < TAP_MAX_AGE)) { done(tap, "refused", "older than a day: tap again"); continue; }
    if (tap.action === "file") {
      const text = String(tap.text || "").trim().slice(0, 4000);
      if (text.length < 8) { done(tap, "refused", "the note is too short to file"); continue; }
      const body = `### Outcome\n${text}\n\n### Where\nother / not sure\n\n### Proof\nA person confirms the outcome.\n\nFiled from the control page (spoken or typed by a founder). Not started: a person adds the start label.`;
      const made = await gh("POST", `/repos/${NOTE_REPO}/issues`, { title: `task: ${text.replace(/\s+/g, " ").slice(0, 80)}`,
        body, labels: ["queue", "discovered"] });
      done(tap, made.status === 200 ? "done" : "refused", made.status === 200 ? `filed ${NOTE_REPO}#${made.data.number}` : `GitHub refused: HTTP ${made.status}`);
      continue;
    }
    const full = String(tap.repo || "");
    const number = Number(tap.number);
    if (!config.repos.includes(full) || !Number.isInteger(number)) { done(tap, "refused", "not an estate repository"); continue; }
    const meta = await reachable(full);
    if (!meta) { done(tap, "refused", "this run cannot reach the repository"); continue; }

    if (tap.action === "start") {
      const issue = await gh("GET", `/repos/${full}/issues/${number}`);
      const verdict = evaluateStartTap({ tap, issue: issue.status === 200 ? issue.data : null });
      if (!verdict.ok) { done(tap, "refused", verdict.note); continue; }
      // The worker label goes on first, so the label that starts a run finds the ticket already assigned.
      for (const label of verdict.remove) await gh("DELETE", `/repos/${full}/issues/${number}/labels/${encodeURIComponent(label)}`);
      const first = await gh("POST", `/repos/${full}/issues/${number}/labels`, { labels: [verdict.add] });
      const second = first.status === 200 ? await gh("POST", `/repos/${full}/issues/${number}/labels`, { labels: [verdict.start] }) : first;
      done(tap, second.status === 200 ? "done" : "refused", second.status === 200
        ? `started with ${verdict.start} for ${verdict.worker === "claude" ? "Claude" : "Devin"}` : `GitHub refused: HTTP ${second.status}`);
      continue;
    }

    if (tap.action !== "merge" && tap.action !== "ready") { done(tap, "refused", "not a kind of tap this worker carries out"); continue; }
    const listed = await gh("GET", `/repos/${full}/pulls/${number}`);
    const read = listed.status === 200 && listed.data.state === "open" ? await readPull(gh, full, listed.data) : null;
    if (!read) { done(tap, "refused", "the pull request is not open, or its checks could not be read"); continue; }

    if (tap.action === "ready") {
      const verdict = evaluateReadyTap({ ...read, defaultBranch: meta.default_branch, config });
      if (!verdict.ok) { done(tap, "refused", verdict.note); continue; }
      const res = await gh("POST", `/repos/${full}/pulls/${number}/ccr/ready_for_review`);
      done(tap, res.status === 200 ? "done" : "refused", res.status === 200
        ? "marked ready: it moves to Ready to merge once its review finishes" : `GitHub refused: HTTP ${res.status}`);
      continue;
    }

    const verdict = evaluateMergeTap({ tap, ...read, defaultBranch: meta.default_branch, config });
    if (!verdict.ok) { done(tap, "refused", verdict.note); continue; }
    const merges = todo.filter((t) => t.action === "merge").length;
    if (merges > 1 && !lock) lock = await takeMergeLock(gh, hub, now, lockSettle);
    if (lock && !lock.held) { done(tap, "waiting", lock.note); continue; }
    const method = config.mergeMethod?.[full] || config.mergeMethod?.default || "squash";
    const res = await gh("PUT", `/repos/${full}/pulls/${number}/merge`, { merge_method: method, sha: read.pr.head.sha });
    done(tap, res.status === 200 && res.data?.merged ? "done" : "refused", res.status === 200 && res.data?.merged
      ? `merged ${full}#${number}` : `merge refused: HTTP ${res.status} ${res.data?.message || ""}`.trim());
  }
  for (const tap of taps.slice(MAX_TAPS_PER_RUN)) done(tap, "waiting", "more than ten taps: this one is next run");
  if (lock?.held) await gh("PATCH", `/repos/${hub}/issues/${lock.number}`, { state: "closed" });
  return results;
}

function arg(argv, name) {
  const at = argv.indexOf(name);
  return at === -1 ? null : argv[at + 1];
}

async function main(argv) {
  const config = loadConfig();
  const gh = async (method, path, body) => ghCli(method, path, body);
  const on = tapsAreOn();
  const asksFile = arg(argv, "--asks");
  if (asksFile) {
    const docs = JSON.parse(readFileSync(asksFile, "utf8"));
    const list = Array.isArray(docs) ? docs : docs.docs || docs.documents || docs.results || [];
    const results = argv.includes("--apply") ? await applyTaps({ gh, config, docs: list, on })
      : waitingTaps(list).map((t) => ({ who: t.who, key: t.key, status: "waiting", note: "read only: --apply was not passed" }));
    writeFileSync(arg(argv, "--results") || join(mkdtempSync(join(tmpdir(), "board-")), "results.json"), JSON.stringify(results, null, 1) + "\n");
    console.log(`taps: ${results.filter((r) => r.status === "done").length} done, ${results.filter((r) => r.status === "refused").length} refused, ${results.filter((r) => r.status === "waiting").length} waiting`);
  }
  const jsonOut = arg(argv, "--json");
  const mdOut = arg(argv, "--markdown");
  if (!jsonOut && !mdOut) return;
  const board = await buildBoard({ gh, config, tapsOn: on });
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(board) + "\n");
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", dateStyle: "short", timeStyle: "short", hour12: false })
    .format(new Date(board.writtenAt)).replace(",", "") + " PT";
  const taps = renderTaps(board, stamp);
  if (mdOut) writeFileSync(mdOut, taps.markdown + "\n");
  console.log(taps.summary);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(`control-board: ${err.message}`);
    process.exit(1);
  });
}
