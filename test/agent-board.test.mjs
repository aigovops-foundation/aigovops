// The agent board sorts queue tickets and pull requests by agent (queue/agents.json). These tests
// pin the sorting and that unreadable data is reported, not shown as empty. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentForPull, agentForTicket, buildAgentBoard, crmRefs, forBob, loadRoster, renderMarkdown, ticketState } from "../scripts/agent-board.mjs";

const roster = loadRoster();
const config = { repos: ["acme/hub", "acme/site"] };
const visible = [{ full_name: "acme/hub" }, { full_name: "acme/site" }];

test("roster: Devin manages, every worker reports to the manager, WORK.md workers are active", () => {
  assert.equal(roster.manager, "devin");
  for (const a of roster.agents.filter((x) => x.role === "worker")) assert.equal(a.reportsTo, "devin");
  const active = roster.agents.filter((a) => a.status === "active" && a.workerLabel).map((a) => a.id).sort();
  assert.deepEqual(active, ["claude", "devin"]);
});

test("ticket state: blocked beats in-progress beats a start label; no start label waits on Bob", () => {
  assert.equal(ticketState(["queue", "ready", "blocked"]), "blocked");
  assert.equal(ticketState(["queue", "ready", "in-progress"]), "working");
  assert.equal(ticketState(["queue", "ready:lite"]), "ready");
  assert.equal(ticketState(["queue", "triaged"]), "waiting");
});

test("ticket owner: ultra is Devin's, the worker label decides, a started unlabelled ticket is Devin's, an unstarted one waits to be assigned", () => {
  assert.equal(agentForTicket(["ready:ultra", "worker:claude"], roster), "devin");
  assert.equal(agentForTicket(["ready", "worker:claude"], roster), "claude");
  assert.equal(agentForTicket(["worker:gemini"], roster), "gemini");
  assert.equal(agentForTicket(["triaged"], roster), null);
  // Fo-text tickets arrive with queue + ready and no worker label (TRIAGE.md), before and after a run locks them.
  assert.equal(agentForTicket(["queue", "ready"], roster), "devin");
  assert.equal(agentForTicket(["queue", "ready", "in-progress"], roster), "devin");
  // Devin blocks it for Bob: WORK.md removes the start and lock labels, and it stays Devin's.
  assert.equal(agentForTicket(["queue", "blocked"], roster), "devin");
});

test("pull owner: branch prefix decides; Bob's own branches belong to no agent", () => {
  assert.equal(agentForPull({ head: { ref: "claude/1-issue-7" } }, roster), "claude");
  assert.equal(agentForPull({ head: { ref: "devin/99-fix" } }, roster), "devin");
  assert.equal(agentForPull({ head: { ref: "bob-tweak" } }, roster), null);
});

test("board: tickets and pulls land in lanes, outside repos are ignored, a refused read is listed", () => {
  const issue = (repo, number, labels) => ({ repository_url: `https://api.github.com/repos/${repo}`, number, title: `t${number}`,
    html_url: `https://github.com/${repo}/issues/${number}`, labels: labels.map((name) => ({ name })) });
  const gh = (method, path) => {
    assert.equal(method, "GET");
    if (path.includes("is:open+is:issue+label:queue")) return { status: 200, data: { items: [
      issue("acme/hub", 1, ["queue", "ready", "worker:claude"]),
      issue("acme/hub", 2, ["queue", "in-progress", "worker:devin"]),
      issue("acme/hub", 3, ["queue", "triaged"]),
      issue("acme/hub", 5, ["queue", "ready", "in-progress"]),
      issue("other/repo", 4, ["queue", "worker:claude"]),
    ] } };
    if (path.includes("is:open+head:claude/")) return { status: 200, data: { items: [
      { repository_url: "https://api.github.com/repos/acme/hub", number: 10, title: "p", html_url: "u", draft: true },
      { repository_url: "https://api.github.com/repos/other/repo", number: 12, title: "x", html_url: "w", draft: true }] } };
    if (path.includes("is:open+head:gemini/")) return { status: 422, data: null };
    return { status: 200, data: { items: path.startsWith("search/repositories") ? visible : [] } };
  };
  const board = buildAgentBoard({ gh, roster, config, now: Date.parse("2026-12-15T00:00:00Z") });
  const by = Object.fromEntries(board.agents.map((a) => [a.id, a]));
  assert.equal(by.claude.counts.ready, 1);
  assert.equal(by.claude.counts.pulls, 1);
  assert.equal(by.devin.counts.working, 2);
  assert.deepEqual(board.toAssign.map((t) => t.number), [3]);
  assert.deepEqual(board.unreadable, [{ what: "Gemini pull requests", status: 422 }]);
  assert.match(by.claude.queueUrl, /worker%3Aclaude/);
  assert.equal(by.fo.queueUrl, null);
  const md = renderMarkdown(board);
  assert.match(md, /Could not read/);
  assert.match(md, /\*\*Open pull requests\*\*\n- \[acme\/hub#10\]\(u\) p \(draft\)/);
  assert.match(md, /\*\*Working\*\*\n- \[acme\/hub#2\]/);
});

test("board: a repository the token can't see is listed even when search succeeds", () => {
  const gh = (method, path) => {
    if (path.startsWith("search/repositories")) return { status: 200, data: { items: [{ full_name: "acme/Hub" }] } };
    return { status: 200, data: { items: [] } };
  };
  const board = buildAgentBoard({ gh, roster, config });
  assert.deepEqual(board.unreadable, [{ what: "acme/site (not visible to this token)", status: 404 }]);
});

test("markdown: waiting and blocked tickets are listed with links, not just counted", () => {
  const gh = (method, path) => {
    if (path.includes("is:open+is:issue+label:queue")) return { status: 200, data: { items: [
      { repository_url: "https://api.github.com/repos/acme/hub", number: 7, title: "needs start", html_url: "h7", labels: [{ name: "queue" }, { name: "worker:claude" }] },
      { repository_url: "https://api.github.com/repos/acme/hub", number: 8, title: "stuck", html_url: "h8", labels: [{ name: "queue" }, { name: "worker:claude" }, { name: "blocked" }] },
    ] } };
    return { status: 200, data: { items: path.startsWith("search/repositories") ? visible : [] } };
  };
  const md = renderMarkdown(buildAgentBoard({ gh, roster, config }));
  assert.match(md, /\*\*Waiting on Start\*\*\n- \[acme\/hub#7\]\(h7\) needs start/);
  assert.match(md, /\*\*Blocked\*\*\n- \[acme\/hub#8\]\(h8\) stuck/);
});

test("board: a refused ticket search is reported, not shown as an empty queue", () => {
  const gh = (method, path) => (path.includes("is:open+is:issue+label:queue") ? { status: 403, data: null }
    : { status: 200, data: { items: path.startsWith("search/repositories") ? visible : [] } });
  const board = buildAgentBoard({ gh, roster, config });
  assert.deepEqual(board.unreadable, [{ what: "queue tickets", status: 403 }]);
});

test("crm refs: one body line, known kinds and numbers only; a name is dropped", () => {
  assert.deepEqual(crmRefs("Outcome: x\ncrm: person:12, deal:3 organization:4\nmore"), ["person:12", "deal:3", "organization:4"]);
  assert.deepEqual(crmRefs("CRM: follow_up:9, person:Avery, invoice:2, person:12, person:12"), ["follow_up:9", "person:12"]);
  assert.deepEqual(crmRefs("no line here"), []);
  assert.deepEqual(crmRefs(null), []);
});

test("done this week and what waits on Bob", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  const paths = [];
  const gh = (method, path) => {
    paths.push(path);
    if (path.includes("is:open+is:issue+label:queue")) return { status: 200, data: { items: [
      { repository_url: "https://api.github.com/repos/acme/hub", number: 7, title: "needs start", html_url: "h7", labels: [{ name: "queue" }, { name: "worker:claude" }], body: "crm: deal:1" },
      { repository_url: "https://api.github.com/repos/acme/hub", number: 8, title: "stuck", html_url: "h8", labels: [{ name: "queue" }, { name: "worker:devin" }, { name: "blocked" }] },
    ] } };
    if (path.includes("is:closed")) return { status: 200, data: { items: [
      { repository_url: "https://api.github.com/repos/acme/hub", number: 5, title: "shipped", html_url: "h5", closed_at: "2026-12-14T10:00:00Z", labels: [{ name: "queue" }, { name: "worker:claude" }], body: "crm: person:2" },
      { repository_url: "https://api.github.com/repos/acme/hub", number: 6, title: "by devin", html_url: "h6", closed_at: "2026-12-13T10:00:00Z", labels: [{ name: "queue" }] },
      { repository_url: "https://api.github.com/repos/other/x", number: 9, title: "outside", html_url: "h9", labels: [{ name: "queue" }] },
    ] } };
    if (path.includes("is:open+head:claude/")) return { status: 200, data: { items: [
      { repository_url: "https://api.github.com/repos/acme/site", number: 20, title: "ready pr", html_url: "p20", draft: false },
      { repository_url: "https://api.github.com/repos/acme/site", number: 21, title: "draft pr", html_url: "p21", draft: true }] } };
    if (path.includes("is:merged+merged:>=2026-12-08T12:00:00Z+head:claude/")) return { status: 200, data: { items: [
      { repository_url: "https://api.github.com/repos/acme/site", number: 19, title: "merged", html_url: "p19", pull_request: { merged_at: "2026-12-15T01:00:00Z" } }] } };
    return { status: 200, data: { items: path.startsWith("search/repositories") ? visible : [] } };
  };
  const board = buildAgentBoard({ gh, roster, config, now });
  const by = Object.fromEntries(board.agents.map((a) => [a.id, a]));
  assert.deepEqual(by.claude.lane.done.map((t) => [t.kind, t.number]), [["pull", 19], ["ticket", 5]]);
  assert.deepEqual(by.claude.lane.done[1].crm, ["person:2"]);
  assert.deepEqual(by.devin.lane.done.map((t) => t.number), [6]);
  assert.equal(by.claude.counts.done, 2);
  assert.ok(paths.some((p) => p.includes("closed:>=2026-12-08T12:00:00Z+")));
  assert.deepEqual(board.forBob.map((t) => [t.tap, t.number]), [["Answer", 8], ["Merge", 20], ["Start", 7]]);
  assert.deepEqual(board.forBob[2].crm, ["deal:1"]);
  const md = renderMarkdown(board);
  assert.match(md, /## Waiting on Bob \(3\)\n- Answer: \[acme\/hub#8\]/);
  assert.match(md, /- Start: \[acme\/hub#7\]\(h7\) needs start · CRM deal:1/);
  assert.match(md, /\*\*Done this week\*\*\n- \[acme\/site#19\]/);
});

test("a refused done search is reported, not shown as nothing done", () => {
  const gh = (method, path) => (path.includes("is:closed") ? { status: 403, data: null }
    : { status: 200, data: { items: path.startsWith("search/repositories") ? visible : [] } });
  const board = buildAgentBoard({ gh, roster, config });
  assert.ok(board.unreadable.some((u) => u.what === "closed queue tickets" && u.status === 403));
});

test("forBob leaves drafts out", () => {
  const a = { id: "claude", lane: { pulls: [{ number: 1, draft: true }], blocked: [], waiting: [] } };
  assert.deepEqual(forBob([a]), []);
});
