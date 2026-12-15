#!/usr/bin/env node
// The agent board: who on the agent team is working on what, read from GitHub. The roster is
// queue/agents.json (Devin manages; Claude and Gemini work; Fo is Bob's front door). The rules are
// queue/WORK.md; where this file and the rulebook disagree, the rulebook wins.
//
// For each agent with a worker label, open `queue` tickets are sorted into working (in-progress),
// ready (has a start label), waiting (no start label yet, so it needs Bob's Start) and blocked. Open
// pull requests are matched to an agent by branch prefix (claude/, devin/, gemini/) through search. A started
// ticket with no worker label is Devin's (WORK.md); an unstarted one sits with the manager as "to
// assign"; an ultra ticket is always Devin's. Search only returns what the token can see, so each
// owner's visible repositories are listed and any missing estate repo is named. Anything that could
// not be read is listed as unreadable, never counted as empty.
//
// Each agent also gets "done": queue tickets closed and agent pull requests merged in the last
// seven days. "forBob" lists what waits on Bob's tap: a pull request out of draft (Merge), a ticket
// with no start label (Start) and a blocked ticket (Answer). A ticket or pull request can name the
// CRM records it moves forward with one line in its body, "crm: person:12, deal:3" (record numbers
// only, never names); those are passed through as `crm` so the control room and the page can tie
// agent work to a record.
//
// This script only reads. It writes nothing to GitHub.
//
// Usage: node scripts/agent-board.mjs [--json <file>] [--markdown <file>]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ghCli, loadConfig } from "./control-board.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ROSTER_PATH = join(ROOT, "queue", "agents.json");
const START_LABELS = new Set(["ready", "ready:lite", "ready:ultra"]);
const CRM_KINDS = new Set(["person", "organization", "deal", "follow_up"]);
const DAY = 24 * 60 * 60 * 1000;

export function loadRoster(path = ROSTER_PATH) {
  return JSON.parse(readFileSync(path, "utf8"));
}

const labelNames = (item) => (item.labels || []).map((l) => (typeof l === "string" ? l : l.name));
const repoOfIssue = (issue) => (issue.repository_url || "").split("/").slice(-2).join("/");

// The CRM records a ticket or pull request names: one body line "crm: person:12, deal:3". Only the
// known kinds and plain numbers are kept, so a name typed there by mistake is dropped, not shown.
export function crmRefs(body) {
  const line = String(body || "").split(/\r?\n/).find((l) => /^\s*crm\s*:/i.test(l));
  if (!line) return [];
  const refs = [];
  for (const part of line.replace(/^\s*crm\s*:/i, "").split(/[,\s]+/)) {
    const m = /^([a-z_]+):(\d{1,9})$/.exec(part.trim().toLowerCase());
    if (m && CRM_KINDS.has(m[1]) && !refs.includes(`${m[1]}:${m[2]}`)) refs.push(`${m[1]}:${m[2]}`);
  }
  return refs;
}

export function ticketState(labels) {
  if (labels.includes("blocked")) return "blocked";
  if (labels.includes("in-progress")) return "working";
  if (labels.some((l) => START_LABELS.has(l))) return "ready";
  return "waiting";
}

// Which agent a ticket belongs to. Ultra is always Devin's (WORK.md); otherwise the worker label
// decides. With no worker label, a ticket that was started, is running or is blocked is Devin's
// (WORK.md: "a ticket with no worker label is Devin's"; Fo-text tickets arrive started, and blocking
// removes the start label while triage skips blocked tickets). Only an unstarted one still has to
// be assigned.
export function agentForTicket(labels, roster) {
  if (labels.includes("ready:ultra")) return roster.manager;
  const agent = roster.agents.find((a) => a.workerLabel && labels.includes(a.workerLabel));
  if (agent) return agent.id;
  return ticketState(labels) === "waiting" ? null : roster.manager;
}

export function agentForPull(pull, roster) {
  const ref = pull.head?.ref || "";
  const agent = roster.agents.find((a) => a.branchPrefix && ref.startsWith(a.branchPrefix));
  return agent ? agent.id : null;
}

export function queueLink(agent, owners) {
  const scope = owners.map((o) => `user:${o}`).join(" ");
  const q = `is:open label:queue label:"${agent.workerLabel}" ${scope}`;
  return `https://github.com/issues?q=${encodeURIComponent(q)}`;
}

const emptyLane = () => ({ working: [], ready: [], waiting: [], blocked: [], pulls: [], done: [] });

// What waits on Bob's tap, from the lanes: Merge for a pull request out of draft, Start for a ticket
// with no start label, Answer for a blocked ticket. The manager's to-assign list is Devin's, not Bob's.
export function forBob(agents) {
  const out = [];
  for (const a of agents) {
    for (const p of a.lane.pulls) if (!p.draft) out.push({ tap: "Merge", agent: a.id, ...p });
    for (const t of a.lane.blocked) out.push({ tap: "Answer", agent: a.id, ...t });
    for (const t of a.lane.waiting) out.push({ tap: "Start", agent: a.id, ...t });
  }
  const order = { Answer: 0, Merge: 1, Start: 2 };
  return out.sort((x, y) => order[x.tap] - order[y.tap]);
}

export function buildAgentBoard({ gh = ghCli, roster = loadRoster(), config = loadConfig(), now = Date.now(), maxPages = 3 } = {}) {
  const repos = new Set(config.repos);
  const owners = [...new Set(config.repos.map((r) => r.split("/")[0]))];
  const unreadable = [];
  const lanes = Object.fromEntries(roster.agents.map((a) => [a.id, emptyLane()]));
  const toAssign = [];

  // Search silently leaves out repositories the token can't see, so list what each owner shows this
  // token (by search, which works where per-repo reads are fenced) and name any estate repo missing.
  for (const owner of owners) {
    const seen = new Set();
    let listed = true;
    for (let page = 1; page <= maxPages; page++) {
      const res = gh("GET", `search/repositories?q=user:${owner}+fork:true&per_page=100&page=${page}`);
      if (res.status !== 200) { unreadable.push({ what: `${owner} repository list`, status: res.status }); listed = false; break; }
      const items = res.data?.items || [];
      for (const r of items) seen.add(String(r.full_name).toLowerCase());
      if (items.length < 100) break;
    }
    if (!listed) continue;
    for (const repo of config.repos.filter((r) => r.split("/")[0] === owner)) {
      if (!seen.has(repo.toLowerCase())) unreadable.push({ what: `${repo} (not visible to this token)`, status: 404 });
    }
  }

  const scope = owners.map((o) => `user:${o}`).join("+");
  for (let page = 1; page <= maxPages; page++) {
    const res = gh("GET", `search/issues?q=is:open+is:issue+label:queue+${scope}&per_page=100&page=${page}`);
    if (res.status !== 200) { unreadable.push({ what: "queue tickets", status: res.status }); break; }
    const items = res.data?.items || [];
    for (const issue of items) {
      const repo = repoOfIssue(issue);
      if (!repos.has(repo)) continue;
      const labels = labelNames(issue);
      const row = { repo, number: issue.number, title: issue.title, url: issue.html_url, state: ticketState(labels),
        labels: labels.filter((l) => l !== "queue"), crm: crmRefs(issue.body) };
      const who = agentForTicket(labels, roster);
      if (who && lanes[who]) lanes[who][row.state].push(row);
      else toAssign.push(row);
    }
    if (items.length < 100) break;
  }

  // One search per agent, by branch prefix (GitHub's head: qualifier matches the start of the name).
  for (const agent of roster.agents.filter((a) => a.branchPrefix)) {
    const res = gh("GET", `search/issues?q=is:pr+is:open+head:${agent.branchPrefix}+${scope}&per_page=100`);
    if (res.status !== 200) { unreadable.push({ what: `${agent.name} pull requests`, status: res.status }); continue; }
    for (const pull of res.data?.items || []) {
      const repo = repoOfIssue(pull);
      if (!repos.has(repo)) continue;
      lanes[agent.id].pulls.push({ repo, number: pull.number, title: pull.title, url: pull.html_url, draft: !!pull.draft,
        crm: crmRefs(pull.body) });
    }
  }

  // Done this week: closed queue tickets and merged agent pull requests, newest first.
  // Full UTC time to the second: a date-only bound would mean midnight and reach up to a day past seven days.
  const since = new Date(now - 7 * DAY).toISOString().replace(/\.\d{3}Z$/, "Z");
  const closed = gh("GET", `search/issues?q=is:issue+is:closed+reason:completed+label:queue+closed:>=${since}+${scope}&per_page=100&sort=updated`);
  if (closed.status !== 200) unreadable.push({ what: "closed queue tickets", status: closed.status });
  else {
    for (const issue of closed.data?.items || []) {
      const repo = repoOfIssue(issue);
      if (!repos.has(repo)) continue;
      const labels = labelNames(issue);
      const who = roster.agents.find((a) => a.workerLabel && labels.includes(a.workerLabel))?.id || roster.manager;
      lanes[who]?.done.push({ kind: "ticket", repo, number: issue.number, title: issue.title, url: issue.html_url,
        at: issue.closed_at || null, crm: crmRefs(issue.body) });
    }
  }
  for (const agent of roster.agents.filter((a) => a.branchPrefix)) {
    const res = gh("GET", `search/issues?q=is:pr+is:merged+merged:>=${since}+head:${agent.branchPrefix}+${scope}&per_page=100`);
    if (res.status !== 200) { unreadable.push({ what: `${agent.name} merged pull requests`, status: res.status }); continue; }
    for (const pull of res.data?.items || []) {
      const repo = repoOfIssue(pull);
      if (!repos.has(repo)) continue;
      lanes[agent.id].done.push({ kind: "pull", repo, number: pull.number, title: pull.title, url: pull.html_url,
        at: pull.pull_request?.merged_at || pull.closed_at || null, crm: crmRefs(pull.body) });
    }
  }
  for (const lane of Object.values(lanes)) lane.done.sort((x, y) => String(y.at).localeCompare(String(x.at)));

  const agents = roster.agents.map((a) => ({
    ...a,
    queueUrl: a.workerLabel ? queueLink(a, owners) : null,
    lane: lanes[a.id],
    counts: Object.fromEntries(Object.entries(lanes[a.id]).map(([k, v]) => [k, v.length])),
  }));
  return { generatedAt: new Date(now).toISOString(), owner: roster.owner, manager: roster.manager, agents,
    forBob: forBob(agents), toAssign, unreadable };
}

const crmNote = (t) => (t.crm?.length ? ` · CRM ${t.crm.join(", ")}` : "");

export function renderMarkdown(board) {
  const lines = [`# Agent board — ${board.generatedAt}`, ""];
  for (const a of board.agents) {
    const c = a.counts;
    const tag = a.status === "active" ? "" : ` (${a.status})`;
    lines.push(`## ${a.name} — ${a.role}${tag}`);
    lines.push(`working ${c.working} · ready ${c.ready} · waiting on Start ${c.waiting} · blocked ${c.blocked} · open PRs ${c.pulls} · done this week ${c.done}`);
    const groups = [["Working", a.lane.working], ["Ready", a.lane.ready], ["Waiting on Start", a.lane.waiting],
      ["Blocked", a.lane.blocked], ["Open pull requests", a.lane.pulls], ["Done this week", a.lane.done]];
    for (const [label, rows] of groups) {
      if (!rows.length) continue;
      lines.push(`**${label}**`);
      for (const t of rows) lines.push(`- [${t.repo}#${t.number}](${t.url}) ${t.title}${t.draft ? " (draft)" : ""}${crmNote(t)}`);
    }
    lines.push("");
  }
  lines.push(`## Waiting on Bob (${board.forBob.length})`);
  for (const t of board.forBob) lines.push(`- ${t.tap}: [${t.repo}#${t.number}](${t.url}) ${t.title}${crmNote(t)}`);
  lines.push("");
  lines.push(`## To assign (${board.toAssign.length})`);
  for (const t of board.toAssign) lines.push(`- [${t.repo}#${t.number}](${t.url}) ${t.title}`);
  if (board.unreadable.length) {
    lines.push("", "## Could not read");
    for (const u of board.unreadable) lines.push(`- ${u.what} (HTTP ${u.status || "error"})`);
  }
  return lines.join("\n") + "\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
  const board = buildAgentBoard();
  const json = arg("--json");
  const md = arg("--markdown");
  if (json) writeFileSync(json, JSON.stringify(board, null, 2));
  if (md) writeFileSync(md, renderMarkdown(board));
  if (!json && !md) process.stdout.write(renderMarkdown(board));
}
