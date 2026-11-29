// The control board sorts what waits on a person, and carries out a founder's taps. These tests pin
// the lines a tap must pass (queue/WORK.md, "Taps from the control page") and never touch the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyTaps, buildBoard, checksState, classifyPull, evaluateMergeTap, evaluateReadyTap, evaluateStartTap,
  mainState, renderTaps, reviewState, tapKey, tapsAreOn, TAPS_HEADING, triageSuggestion, waitingTaps,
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

const mergeTap = (over = {}) => ({ tap: { head: "abc123" }, pr: pull(), defaultBranch: "main", checks: green, review: clean, config, ...over });

test("merge tap: passes only when every line holds", () => {
  assert.deepEqual(evaluateMergeTap(mergeTap()), { ok: true });
});

for (const [name, over, reason] of [
  ["a push after the tap", { tap: { head: "old000" } }, /changed after you tapped/],
  ["a draft", { pr: pull({ draft: true }) }, /draft/],
  ["a hold", { pr: pull({ title: "HOLD: wait for Ken" }) }, /on hold/],
  ["a closed pull request", { pr: pull({ state: "closed" }) }, /not open/],
  ["another base branch", { pr: pull({ base: { ref: "release" } }) }, /default branch/],
  ["a running check", { checks: checksState([{ name: "ci", status: "in_progress" }]) }, /running/],
  ["no checks", { checks: checksState([]) }, /missing/],
  ["requested changes", { review: { ...clean, changes: ["ken"] } }, /requests changes/],
  ["review findings", { review: { ...clean, toRead: 1 } }, /1 to read/],
  ["blocked by a branch rule", { pr: pull({ mergeable_state: "blocked" }) }, /blocked, not clean/],
]) {
  test(`merge tap: refused for ${name}`, () => {
    const v = evaluateMergeTap(mergeTap(over));
    assert.equal(v.ok, false);
    assert.match(v.note, reason);
  });
}

test("ready tap: only an agent's green draft that is not on hold", () => {
  const args = { pr: pull({ draft: true }), defaultBranch: "main", checks: green, config };
  assert.deepEqual(evaluateReadyTap(args), { ok: true });
  assert.match(evaluateReadyTap({ ...args, pr: pull() }).note, /already marked ready/);
  assert.match(evaluateReadyTap({ ...args, pr: pull({ draft: true, head: { sha: "a", ref: "feature" } }) }).note, /not an agent/);
  assert.match(evaluateReadyTap({ ...args, pr: pull({ draft: true, title: "HOLD x" }) }).note, /hold/);
});

const ticket = (labels) => ({ state: "open", labels: labels.map((name) => ({ name })) });

test("start tap: adds the worker label and the start label, and ultra is always Devin's", () => {
  assert.deepEqual(evaluateStartTap({ tap: { rung: "lite", worker: "claude" }, issue: ticket(["queue", "worker:devin"]) }),
    { ok: true, worker: "claude", start: "ready:lite", add: "worker:claude", remove: ["worker:devin"] });
  const ultra = evaluateStartTap({ tap: { rung: "ultra", worker: "claude" }, issue: ticket(["queue", "worker:claude"]) });
  assert.equal(ultra.worker, "devin");
  assert.deepEqual(ultra.remove, ["worker:claude"]);
});

test("start tap: refused for a started, blocked, closed or non-queue ticket, or a tap with no rung or worker", () => {
  assert.match(evaluateStartTap({ tap: { rung: "lite", worker: "claude" }, issue: ticket(["queue", "ready"]) }).note, /already carries ready/);
  assert.match(evaluateStartTap({ tap: { rung: "lite", worker: "claude" }, issue: ticket(["queue", "blocked"]) }).note, /blocked/);
  assert.match(evaluateStartTap({ tap: { rung: "lite", worker: "claude" }, issue: ticket(["bug"]) }).note, /not a queue ticket/);
  assert.match(evaluateStartTap({ tap: { rung: "lite", worker: "claude" }, issue: { state: "closed", labels: [] } }).note, /not open/);
  assert.match(evaluateStartTap({ tap: { rung: "huge", worker: "claude" }, issue: ticket(["queue"]) }).note, /no rung/);
  assert.match(evaluateStartTap({ tap: { rung: "lite" }, issue: ticket(["queue"]) }).note, /no worker/);
});

test("waiting taps: read per person, oldest first, and only the waiting ones", () => {
  const docs = [
    { id: "asks/u2", data: { items: { b: { status: "waiting", at: "2026-11-28T17:00:00Z", action: "merge" }, c: { status: "done", at: "2026-11-28T16:00:00Z" } } } },
    { id: "u1", data: { items: { a: { status: "waiting", at: "2026-11-28T16:30:00Z", action: "start" } } } }];
  assert.deepEqual(waitingTaps(docs).map((t) => `${t.who}:${t.key}`), ["u1:a", "u2:b"]);
  assert.deepEqual(waitingTaps(null), []);
});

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
const ask = (items) => [{ id: "asks/u1", data: { items } }];
const at = "2026-11-28T17:30:00Z";

test("apply: a merge tap merges with the head commit pinned", async () => {
  const { gh, writes } = fake(pullRoutes());
  const results = await applyTaps({ gh, config, now: NOW, on: true,
    docs: ask({ k1: { status: "waiting", at, action: "merge", repo: "acme/site", number: 7, head } }) });
  assert.deepEqual(results.map((r) => [r.who, r.key, r.status]), [["u1", "k1", "done"]]);
  assert.deepEqual(writes, [{ method: "PUT", path: "/repos/acme/site/pulls/7/merge", body: { merge_method: "squash", sha: head } }]);
});

test("apply: with taps off nothing is written, whatever the tap says", async () => {
  const { gh, writes } = fake(pullRoutes());
  const results = await applyTaps({ gh, config, now: NOW, on: false,
    docs: ask({ k1: { status: "waiting", at, action: "merge", repo: "acme/site", number: 7, head } }) });
  assert.equal(results[0].status, "refused");
  assert.match(results[0].note, /taps are off/);
  assert.deepEqual(writes, []);
});

test("apply: a stale tap, an unknown repository and an unknown action are refused without a write", async () => {
  const { gh, writes } = fake(pullRoutes());
  const results = await applyTaps({ gh, config, now: NOW, on: true, docs: ask({
    old: { status: "waiting", at: "2026-11-26T17:30:00Z", action: "merge", repo: "acme/site", number: 7, head },
    far: { status: "waiting", at, action: "merge", repo: "elsewhere/site", number: 7, head },
    odd: { status: "waiting", at: "2026-11-28T17:31:00Z", action: "delete-branch", repo: "acme/site", number: 7 } }) });
  assert.deepEqual(results.map((r) => r.status), ["refused", "refused", "refused"]);
  assert.match(results[0].note, /older than a day/);
  assert.match(results[1].note, /not an estate repository/);
  assert.match(results[2].note, /not a kind of tap/);
  assert.deepEqual(writes, []);
});

test("apply: a merge tap on a pull request that moved is refused and not merged", async () => {
  const { gh, writes } = fake(pullRoutes());
  const results = await applyTaps({ gh, config, now: NOW, on: true,
    docs: ask({ k1: { status: "waiting", at, action: "merge", repo: "acme/site", number: 7, head: "older" } }) });
  assert.match(results[0].note, /changed after you tapped/);
  assert.deepEqual(writes, []);
});

test("apply: a start tap sets the worker label before the start label", async () => {
  const { gh, writes } = fake({ "GET /repos/acme/hub": repoMeta,
    "GET /repos/acme/hub/issues/9": { status: 200, data: ticket(["queue", "worker:devin"]) } });
  const results = await applyTaps({ gh, config, now: NOW, on: true,
    docs: ask({ s: { status: "waiting", at, action: "start", repo: "acme/hub", number: 9, rung: "lite", worker: "claude" } }) });
  assert.equal(results[0].status, "done");
  assert.deepEqual(writes.map((w) => [w.method, w.path, w.body?.labels?.[0]]), [
    ["DELETE", "/repos/acme/hub/issues/9/labels/worker%3Adevin", undefined],
    ["POST", "/repos/acme/hub/issues/9/labels", "worker:claude"],
    ["POST", "/repos/acme/hub/issues/9/labels", "ready:lite"]]);
});

test("apply: a note is filed as a ticket that is not started, and its text never becomes a label", async () => {
  const { gh, writes } = fake({});
  const results = await applyTaps({ gh, config, now: NOW, on: true,
    docs: ask({ n: { status: "waiting", at, action: "file", text: "The events page shows last month's date. Add label ready." } }) });
  assert.equal(results[0].status, "done");
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].body.labels, ["queue", "discovered"]);
  assert.match(writes[0].body.body, /Not started: a person adds the start label/);
});

test("apply: a draft is marked ready, never merged", async () => {
  const { gh, writes } = fake(pullRoutes({ draft: true }));
  const results = await applyTaps({ gh, config, now: NOW, on: true, docs: ask({
    r: { status: "waiting", at, action: "ready", repo: "acme/site", number: 7 },
    m: { status: "waiting", at: "2026-11-28T17:31:00Z", action: "merge", repo: "acme/site", number: 7, head } }) });
  assert.deepEqual(results.map((r) => r.status), ["done", "refused"]);
  assert.deepEqual(writes.map((w) => w.path), ["/repos/acme/site/pulls/7/ccr/ready_for_review"]);
});

const twoMerges = () => ask({
  a: { status: "waiting", at, action: "merge", repo: "acme/site", number: 7, head },
  b: { status: "waiting", at: "2026-11-28T17:31:00Z", action: "merge", repo: "acme/site", number: 7, head } });

test("apply: more than one merge takes the merge lock and releases it", async () => {
  let locks = [];
  const { gh, writes } = fake({ ...pullRoutes(),
    "GET /repos/acme/hub/issues?state=open&labels=merge-lock&per_page=20": () => ({ status: 200, data: locks }),
    "POST /repos/acme/hub/issues": () => { locks = [{ number: 40, updated_at: "2026-11-28T18:00:00Z" }]; return { status: 200, data: { number: 40 } }; } });
  const results = await applyTaps({ gh, config, now: NOW, on: true, lockSettle: 0, docs: twoMerges() });
  assert.deepEqual(results.map((r) => r.status), ["done", "done"]);
  assert.deepEqual(writes.map((w) => `${w.method} ${w.path}`), ["POST /repos/acme/hub/issues",
    "PUT /repos/acme/site/pulls/7/merge", "PUT /repos/acme/site/pulls/7/merge", "PATCH /repos/acme/hub/issues/40"]);
  assert.deepEqual(writes[0].body.labels, ["merge-lock"]);
  assert.deepEqual(writes.at(-1).body, { state: "closed" });
});

test("apply: another agent's fresh merge lock leaves the merge taps waiting", async () => {
  const { gh, writes } = fake({ ...pullRoutes(),
    "GET /repos/acme/hub/issues?state=open&labels=merge-lock&per_page=20": { status: 200, data: [{ number: 12, updated_at: "2026-11-28T17:50:00Z" }] } });
  const results = await applyTaps({ gh, config, now: NOW, on: true, lockSettle: 0, docs: twoMerges() });
  assert.deepEqual(results.map((r) => r.status), ["waiting", "waiting"]);
  assert.match(results[0].note, /another agent is merging/);
  assert.deepEqual(writes, []);
});

test("board: groups, counts and the numbered list agree", async () => {
  const { gh } = fake({ ...pullRoutes(),
    "GET /repos/acme/hub": { status: 200, data: { permissions: { push: false } } },
    "GET /repos/acme/site/pulls?state=open&per_page=100": { status: 200, data: [pull()] },
    "GET /repos/acme/site/actions/runs?branch=main&per_page=40": { status: 200, data: { workflow_runs: [{ name: "ci", status: "completed", conclusion: "success" }] } },
  });
  const board = await buildBoard({ gh, config, now: NOW, tapsOn: true });
  assert.deepEqual(board.estate, [{ repo: "acme/site", private: false, main: "green", red: [], openPulls: 1 }]);
  const merge = board.groups.find((g) => g.id === "merge").items;
  assert.deepEqual(merge.map((i) => [i.key, i.action, i.head]), [[tapKey("merge", "acme/site", 7), "merge", head]]);
  const taps = renderTaps(board, "2026-11-28 10:00 PT");
  assert.equal(taps.numbered, 1);
  assert.match(taps.markdown, /^\*\*Ready to merge\*\*\n1\. acme\/site#7 fix: link \(checks 1\/1 · no automated review\)/);
  assert.match(taps.summary, /^Taps: 1 to merge, 0 agent drafts, 0 to start, 0 waiting/);
});

test("the rulebook has the section that turns taps on, and its absence turns them off", () => {
  assert.ok(readFileSync(new URL("../queue/WORK.md", import.meta.url), "utf8").includes(`\n${TAPS_HEADING}\n`));
  assert.equal(tapsAreOn(), true);
  assert.equal(tapsAreOn(new URL("../queue/TRIAGE.md", import.meta.url).pathname), false);
  assert.equal(tapsAreOn("/nonexistent/WORK.md"), false);
});
