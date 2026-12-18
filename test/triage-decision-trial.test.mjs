import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import {
  buildRequest,
  buildState,
  collect,
  extractReferences,
  parseAnswer,
  report,
  rulesPick,
  score,
} from "../scripts/triage-decision-trial.mjs";

const labeled = (name, login) => ({ event: "labeled", label: { name }, actor: { login } });

test("Bob's pick is the first start label a person added; bots are skipped", () => {
  const events = [
    labeled("queue", "bobrapp"),
    labeled("ready:lite", "devin-ai-integration[bot]"),
    labeled("ready", "bobrapp"),
    labeled("ready:ultra", "bobrapp"),
  ];
  const comments = [
    { body: "Triage — start with `ready`: one file · worker: Claude" },
    { body: "Escalating to ultra: root cause unknown" },
  ];
  assert.deepEqual(extractReferences(events, comments), {
    bob: "ready", triage: "ready", final: "ready:ultra", escalated: true,
  });
});

test("the request carries no start or worker labels, so the answer is not given away", () => {
  const issue = {
    number: 7, title: "task: fix a link", body: "x".repeat(9000),
    user: { login: "devin-ai-integration[bot]" },
    labels: [{ name: "queue" }, { name: "ready:lite" }, { name: "worker:claude" }, { name: "triaged" }, { name: "discovered" }],
  };
  const state = buildState(issue, "o/r");
  assert.deepEqual(state.labels, ["queue", "discovered"]);
  assert.equal(state.filed_by, "automation");
  assert.equal(state.body.length, 6000);
  const req = buildRequest(state, "m");
  assert.equal(req.questions.rung.type, "choice");
  assert.deepEqual(Object.keys(req.questions.rung.criteria), ["ready:lite", "ready", "ready:ultra"]);
});

test("parseAnswer reads answers.rung and refuses anything that is not a rung", () => {
  assert.equal(parseAnswer({ answers: { rung: { choice: "ready", confidence: 0.7 } } }).choice, "ready");
  assert.equal(parseAnswer({ answers: { rung: { choice: "ready" } } }).confidence, null);
  assert.throws(() => parseAnswer({ answers: { rung: { choice: "ship it" } } }), /unexpected choice/);
  assert.throws(() => parseAnswer({}), /no answers.rung/);
});

test("score counts too-low and too-high picks separately", () => {
  const rows = [
    { bob: "ready", pick: "ready" },
    { bob: "ready:ultra", pick: "ready" },
    { bob: "ready:lite", pick: "ready:ultra" },
    { bob: null, pick: "ready" },
  ];
  const s = score(rows, "bob");
  assert.deepEqual([s.n, s.right, s.under, s.over], [3, 1, 1, 1]);
  assert.equal(s.matrix["ready:ultra"].ready, 1);
  assert.match(report(rows.map((r, i) => ({ ...r, number: i, title: "t" })), { backend: "x", repo: "o/r", ms: [] }), /Bob's pick \| 3 \| 1 \(33%\)/);
});

test("rules floor sends failing dependency updates to ultra and docs to lite", () => {
  assert.equal(rulesPick({ title: "red: o/r#1 dependency update is failing", body: "" }).choice, "ready:ultra");
  assert.equal(rulesPick({ title: "task: README points at the work queue", body: "" }).choice, "ready:lite");
});

test("collect skips pull requests and tickets with no queue label or reference", () => {
  const pages = {
    "repos/o/r/issues?state=all&per_page=100&page=1": [
      { number: 1, title: "a", labels: [{ name: "queue" }], user: { login: "bobrapp" } },
      { number: 2, title: "b", labels: [], user: { login: "bobrapp" } },
      { number: 3, title: "c", labels: [{ name: "queue" }], pull_request: {} },
    ],
  };
  const fetcher = (path) => pages[path] ?? [];
  const tickets = collect("o/r", fetcher);
  assert.deepEqual(tickets.map((t) => t.issue.number), [1]);
});

test("a decision server's answer comes back as a rung", async () => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const parsed = JSON.parse(body);
      assert.ok(parsed.questions.rung);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ answers: { rung: { choice: "ready:lite", confidence: 0.9 } } }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const res = await fetch(`http://127.0.0.1:${port}/v1/systemone`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(buildRequest({ title: "t", body: "" }, "m")),
  });
  assert.equal(parseAnswer(await res.json()).choice, "ready:lite");
  server.close();
});
