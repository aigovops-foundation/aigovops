// The control board sorts what waits on a person. These tests pin how it sorts (queue/WORK.md,
// "Merging") and that it only reads. They never touch the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBoard, checksState, classifyPull, mainState, renderTaps, reviewState, tapKey, triageSuggestion,
} from "../scripts/control-board.mjs";

const config = { digestRepo: "acme/hub", holdLabels: ["hold", "do-not-merge", "blocked"], mergeMethod: { default: "squash" },
  repos: ["acme/site", "acme/hub"] };
const NOW = Date.parse("2026-11-28T18:00:00Z");
const green = checksState([{ name: "ci", status: "completed", conclusion: "success" }]);
const clean = { toRead: 0, changes: [], reviewed: true };
const pull = (over = {}) => ({ number: 7, state: "open", draft: false, title: "fix: link", base: { ref: "main" },
  head: { sha: "abc123", ref: "claude/1-issue-7" }, user: { login: "bobrapp" }, labels: [], mergeable_state: "clean", ...over });

test("checks: none is not green, a pending status is running, a failed run is red", () => {
  assert.equal(checksState([], []).state, "none");
  assert.equal(green.state, "green");
  assert.equal(checksState([{ name: "ci", status: "completed", conclusion: "success" }],
    [{ context: "Devin Review", state: "pending", created_at: "2026-11-28T10:00:00Z" }]).state, "running");
  assert.deepEqual(checksState([{ name: "ci", status: "completed", conclusion: "failure" }]).red, ["ci"]);
});

test("checks: only the newest status of a context counts", () => {
  const s = checksState([], [
    { context: "Devin Review", state: "pending", created_at: "2026-11-28T10:00:00Z" },
    { context: "Devin Review", state: "success", created_at: "2026-11-28T10:01:00Z" }]);
  assert.equal(s.state, "green");
  assert.equal(s.total, 1);
});

test("default branch: the newest run of each workflow decides, and Dependabot's own jobs do not count", () => {
  assert.equal(mainState([]).main, "none");
  assert.equal(mainState([{ name: "ci", status: "completed", conclusion: "success" },
    { name: "ci", status: "completed", conclusion: "failure" }]).main, "green");
  assert.deepEqual(mainState([{ name: "pages", status: "completed", conclusion: "failure" },
    { name: "ci", status: "in_progress" }]), { main: "red", red: ["pages"] });
  assert.equal(mainState([{ name: "npm", event: "dynamic", status: "completed", conclusion: "failure" },
    { name: "ci", status: "completed", conclusion: "success" }]).main, "green");
});

test("review: posted findings and hidden flags both count as something to read", () => {
  const bot = { login: "devin-ai-integration[bot]" };
  const r = reviewState([{ user: bot, state: "COMMENTED", body: "**Devin Review** found 1 potential issue. 1 flag not posted on this PR by your GitHub settings." }],
    [{ user: bot, in_reply_to_id: null }, { user: { login: "bobrapp" }, in_reply_to_id: 5 }]);
  assert.equal(r.toRead, 2);
  assert.equal(reviewState([{ user: bot, state: "COMMENTED", body: "No Issues Found" }], []).toRead, 0);
  assert.deepEqual(reviewState([{ user: { login: "ken" }, state: "CHANGES_REQUESTED", body: "" }], []).changes, ["ken"]);
});

test("a clean, green pull request with a clean review can be merged by a tap", () => {
  const v = classifyPull({ pr: pull(), defaultBranch: "main", checks: green, review: clean, config });
  assert.equal(v.group, "merge");
  assert.equal(v.action, "merge");
});

test("a pull request the reviewer left findings on is listed without a merge tap", () => {
  const v = classifyPull({ pr: pull(), defaultBranch: "main", checks: green, review: { ...clean, toRead: 2 }, config });
  assert.equal(v.group, "merge");
  assert.equal(v.action, undefined);
  assert.match(v.fact, /2 to read/);
});

for (const [name, over, extra, expected] of [
  ["an agent's green draft offers Mark ready", { draft: true }, {}, "drafts"],
  ["a person's draft is not waiting on anyone", { draft: true, head: { sha: "a", ref: "feature" } }, {}, null],
  ["a HOLD title is held", { title: "[HOLD] skip list" }, {}, "held"],
  ["merge at cutover is held", { title: "site: merge at cutover" }, {}, "held"],
  ["the word hold anywhere in the title is held", { title: "F-AI Friday: read the case list (hold for library approval)" }, {}, "held"],
  ["WIP is held", { title: "WIP: new footer" }, {}, "held"],
  ["a word that only contains hold is not", { title: "fix: placeholder text and threshold" }, {}, "merge"],
  ["a hold label is held", { labels: [{ name: "do-not-merge" }] }, {}, "held"],
  ["blocked on a review waits on an approval", { mergeable_state: "blocked" }, {}, "approval"],
  ["behind its base is not ready", { mergeable_state: "behind" }, {}, null],
  ["another base branch is ignored", { base: { ref: "release" } }, {}, null],
  ["requested changes are not ready", {}, { review: { ...clean, changes: ["ken"] } }, null],
  ["red checks are counted, not listed", {}, { checks: checksState([{ name: "ci", status: "completed", conclusion: "failure" }]) }, "red"],
  ["running checks are not ready", {}, { checks: checksState([{ name: "ci", status: "in_progress" }]) }, null],
  ["no checks are not ready", {}, { checks: checksState([]) }, null],
]) {
  test(`sorting: ${name}`, () => {
    const v = classifyPull({ pr: pull(over), defaultBranch: "main", checks: green, review: clean, config, ...extra });
    assert.equal(v ? v.group : null, expected);
  });
}

test("triage: the suggested label and worker are read from the comment and the labels", () => {
  const comments = [{ body: "Triage — start with `ready:lite`: copy on one page · worker: Claude" }];
  assert.deepEqual(triageSuggestion({ labels: [] }, comments), { rung: "lite", worker: "claude" });
  assert.deepEqual(triageSuggestion({ labels: [{ name: "worker:devin" }] }, comments), { rung: "lite", worker: "devin" });
  assert.deepEqual(triageSuggestion({ labels: [{ name: "worker:claude" }] },
    [{ body: "Triage — start with `ready:ultra`: two repositories" }]), { rung: "ultra", worker: "devin" });
  assert.deepEqual(triageSuggestion({ labels: [] }, [{ body: "Looks fine" }]), { rung: null, worker: null });
});

test("triage: a blocked-by note supersedes a start recommendation until triage routes it again", () => {
  const issue = { labels: [{ name: "worker:claude" }, { name: "triaged" }] };
  const routed = { body: "Triage — start with `ready:lite`: copy on one page · worker: Claude" };
  const deferred = { body: "Triage — blocked-by owner/repo#251: docs/one.md; revisit after that PR merges or closes" };
  assert.deepEqual(triageSuggestion(issue, [routed, deferred]), { rung: null, worker: "claude" });
  assert.deepEqual(triageSuggestion(issue, [routed, deferred, routed]), { rung: "lite", worker: "claude" });
});

const mergeTap = (over = {}) => ({ tap: { head: "abc123" }, pr: pull(), defaultBranch: "main", checks: green, review: clean, config, ...over });

// A fake GitHub that answers from a table and records every write.
function fake(table) {
  const writes = [];
  const gh = async (method, path, body) => {
    if (method !== "GET") { writes.push({ method, path, body }); }
    const hit = table[`${method} ${path}`];
    if (hit) return typeof hit === "function" ? hit(body) : hit;
    return { status: method === "GET" ? 404 : 200, data: method === "GET" ? {} : {} };
  };
  return { gh, writes };
}

const repoMeta = { status: 200, data: { permissions: { push: true }, default_branch: "main", private: false } };
const head = "abc123";
const pullRoutes = (over = {}) => ({
  "GET /repos/acme/site": repoMeta,
  "GET /repos/acme/site/pulls/7": { status: 200, data: pull(over) },
  [`GET /repos/acme/site/commits/${head}/check-runs?per_page=100`]: { status: 200, data: { check_runs: [{ name: "ci", status: "completed", conclusion: "success" }] } },
  [`GET /repos/acme/site/commits/${head}/statuses?per_page=100`]: { status: 200, data: [] },
  "GET /repos/acme/site/pulls/7/reviews?per_page=100": { status: 200, data: [] },
  "GET /repos/acme/site/pulls/7/comments?per_page=100": { status: 200, data: [] },
  "PUT /repos/acme/site/pulls/7/merge": { status: 200, data: { merged: true, sha: "fff" } },
});
test("board: groups, counts and the numbered list agree", async () => {
  const { gh } = fake({ ...pullRoutes(),
    "GET /repos/acme/hub": { status: 200, data: { permissions: { push: false } } },
    "GET /repos/acme/site/pulls?state=open&per_page=100": { status: 200, data: [pull()] },
    "GET /repos/acme/site/actions/runs?branch=main&per_page=40": { status: 200, data: { workflow_runs: [{ name: "ci", status: "completed", conclusion: "success" }] } },
  });
  const board = await buildBoard({ gh, config, now: NOW });
  assert.deepEqual(board.estate, [{ repo: "acme/site", private: false, main: "green", red: [], openPulls: 1 }]);
  const merge = board.groups.find((g) => g.id === "merge").items;
  assert.deepEqual(merge.map((i) => [i.key, i.action, i.head]), [[tapKey("merge", "acme/site", 7), "merge", head]]);
  const taps = renderTaps(board, "2026-11-28 10:00 PT");
  assert.equal(taps.numbered, 1);
  assert.match(taps.markdown, /^\*\*Ready to merge\*\*\n1\. acme\/site#7 fix: link \(checks 1\/1 · no automated review\)/);
  assert.match(taps.summary, /^Taps: 1 to merge, 0 agent drafts, 0 to start, 0 waiting/);
});

test("board: it only reads, whatever it is given", async () => {
  const { gh, writes } = fake({ ...pullRoutes(),
    "GET /repos/acme/hub": repoMeta,
    "GET /repos/acme/site/pulls?state=open&per_page=100": { status: 200, data: [pull()] },
  });
  await buildBoard({ gh, config, now: NOW });
  assert.deepEqual(writes, []);
});

test("review: one reviewer's later clean review does not hide another's unposted flags", () => {
  const devin = { login: "devin-ai-integration[bot]" };
  const copilot = { login: "copilot-pull-request-reviewer[bot]" };
  const state = reviewState([
    { user: devin, state: "COMMENTED", body: "Devin Review found 1 potential issue. 1 flag not posted on this PR." },
    { user: copilot, state: "COMMENTED", body: "Copilot reviewed 3 files and found no issues." },
  ], []);
  assert.equal(state.toRead, 1);
});
