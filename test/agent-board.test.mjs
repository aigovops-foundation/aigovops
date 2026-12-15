// The agent board sorts queue tickets and pull requests by agent (queue/agents.json). These tests
// pin the sorting and that unreadable data is reported, not shown as empty. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentForPull, agentForTicket, buildAgentBoard, loadRoster, renderMarkdown, ticketState } from "../scripts/agent-board.mjs";

const roster = loadRoster();
const config = { repos: ["acme/hub", "acme/site"] };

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

test("ticket owner: ultra is Devin's, the worker label decides otherwise, none goes to the manager to assign", () => {
  assert.equal(agentForTicket(["ready:ultra", "worker:claude"], roster), "devin");
  assert.equal(agentForTicket(["ready", "worker:claude"], roster), "claude");
  assert.equal(agentForTicket(["worker:gemini"], roster), "gemini");
  assert.equal(agentForTicket(["triaged"], roster), null);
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
    if (path.includes("label:queue")) return { status: 200, data: { items: [
      issue("acme/hub", 1, ["queue", "ready", "worker:claude"]),
      issue("acme/hub", 2, ["queue", "in-progress", "worker:devin"]),
      issue("acme/hub", 3, ["queue", "triaged"]),
      issue("other/repo", 4, ["queue", "worker:claude"]),
    ] } };
    if (path.includes("head:claude/")) return { status: 200, data: { items: [
      { repository_url: "https://api.github.com/repos/acme/hub", number: 10, title: "p", html_url: "u", draft: true },
      { repository_url: "https://api.github.com/repos/other/repo", number: 12, title: "x", html_url: "w", draft: true }] } };
    if (path.includes("head:gemini/")) return { status: 422, data: null };
    return { status: 200, data: { items: [] } };
  };
  const board = buildAgentBoard({ gh, roster, config, now: Date.parse("2026-12-15T00:00:00Z") });
  const by = Object.fromEntries(board.agents.map((a) => [a.id, a]));
  assert.equal(by.claude.counts.ready, 1);
  assert.equal(by.claude.counts.pulls, 1);
  assert.equal(by.devin.counts.working, 1);
  assert.deepEqual(board.toAssign.map((t) => t.number), [3]);
  assert.deepEqual(board.unreadable, [{ what: "Gemini pull requests", status: 422 }]);
  assert.match(by.claude.queueUrl, /worker%3Aclaude/);
  assert.equal(by.fo.queueUrl, null);
  assert.match(renderMarkdown(board), /Could not read/);
});

test("board: a refused ticket search is reported, not shown as an empty queue", () => {
  const gh = (method, path) => (path.includes("label:queue") ? { status: 403, data: null } : { status: 200, data: { items: [] } });
  const board = buildAgentBoard({ gh, roster, config });
  assert.deepEqual(board.unreadable, [{ what: "queue tickets", status: 403 }]);
});
