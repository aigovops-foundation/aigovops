#!/usr/bin/env node
// The control board: one read of what is waiting on a person across the estate. The Claude worker
// writes it, twice a day, as the numbered taps list in aigovops-foundation/Omni-Rapp-June-2026#502,
// and as data for the older control page. The rules are queue/WORK.md, "Merging" and "The control
// room"; where this file and the rulebook disagree, the rulebook wins.
//
// For every repository in queue/estate-repos.json that this run may write to, the open pull
// requests are sorted into: ready to merge, agent drafts with green checks, green and waiting on an
// approval. Open `queue` tickets with no start label are listed with the label and worker the
// nightly triage suggested. Each repository's default branch is reported green, red or running.
// Unknown is not green: a pull request whose checks or reviews cannot be read is in no group.
//
// This script only reads. Taps are no longer carried out here: a founder's tap goes to the control
// room app (https://aigovops.floot.app), which checks and makes the one change itself, at once.
//
// Usage: node scripts/control-board.mjs [--json <file>] [--markdown <file>]
// GitHub is read through `gh api`, the cloud worker's authenticated route; this file never sees a
// token. The old --asks/--results flags are still accepted, apply nothing, and say so.

import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CONFIG_PATH = join(ROOT, "queue", "estate-repos.json");

const GREEN = new Set(["success", "skipped", "neutral"]);
const RED_CI = new Set(["failure", "timed_out", "startup_failure", "action_required"]);
const START_LABELS = { lite: "ready:lite", normal: "ready", ultra: "ready:ultra" };
const NOT_WAITING = ["ready", "ready:lite", "ready:ultra", "in-progress", "blocked"];
const REVIEW_BOTS = new Set(["devin-ai-integration[bot]", "copilot-pull-request-reviewer[bot]"]);
const AGENT_BRANCH = /^(claude|devin)\//;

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
  // Each reviewer's own latest summary counts, so one bot's clean review cannot hide another's flags.
  const latest = new Map();
  for (const r of reviews) if (REVIEW_BOTS.has(r.user?.login) && r.body) latest.set(r.user.login, r);
  const hidden = [...latest.values()].reduce((n, r) => n + Number(/(\d+) flags? not posted/i.exec(r.body)?.[1] || 0), 0);
  const last = [...latest.values()].at(-1);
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
export async function buildBoard({ gh, config, now = Date.now(), maxPulls = 80 }) {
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

  return { v: 1, writtenAt: new Date(now).toISOString(), tapsOn: false,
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

function arg(argv, name) {
  const at = argv.indexOf(name);
  return at === -1 ? null : argv[at + 1];
}

async function main(argv) {
  const config = loadConfig();
  const gh = async (method, path, body) => ghCli(method, path, body);
  const results = arg(argv, "--results");
  if (arg(argv, "--asks")) {
    // Kept so an older worker prompt does not fail: taps now go through the control room app.
    if (results) writeFileSync(results, "[]\n");
    console.log("taps: none applied here. A founder's tap is carried out by the control room app (aigovops.floot.app).");
  }
  const jsonOut = arg(argv, "--json");
  const mdOut = arg(argv, "--markdown");
  if (!jsonOut && !mdOut) return;
  const board = await buildBoard({ gh, config });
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
