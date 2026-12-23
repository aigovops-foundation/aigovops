// Healthchecks dead-man's-switch ping for estate-sweep.yml:
//   - no ping when zero repositories were checked (empty, all unreachable, or all archived)
//   - no ping when the ping URL secret is unset, and the run still passes (exit 0)
//   - never logs the ping URL
//   - estate-sweep.yml invokes the helper only on default-branch success()

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { countSweepWork, sendHeartbeat } from "../scripts/healthcheck-ping.mjs";

const SCRIPT = fileURLToPath(new URL("../scripts/healthcheck-ping.mjs", import.meta.url));
const workflow = readFileSync(new URL("../.github/workflows/estate-sweep.yml", import.meta.url), "utf8");

test("sweep: zero repositories checked sends no ping", async () => {
  let called = 0;
  const fetchImpl = async () => { called += 1; return { status: 200 }; };

  for (const report of [
    null,
    {},
    { repos: [] },
    { repos: [{ repo: "org/a", access: false, errors: ["repo: HTTP 401"] }] },
    { repos: [{ repo: "org/b", access: true, archived: true }] },
  ]) {
    const work = countSweepWork(report);
    assert.equal(work.ok, false);
    assert.equal(work.checked, 0);
    const res = await sendHeartbeat({ url: "https://hc-ping.test/secret-uuid", work, fetchImpl });
    assert.equal(res.sent, false);
    assert.equal(res.skipped, true);
  }
  assert.equal(called, 0);
});

test("sweep: >= 1 reachable non-archived repository sends one GET ping", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, opts }); return { status: 200 }; };
  const work = countSweepWork({
    repos: [
      { repo: "org/down", access: false },
      { repo: "org/old", access: true, archived: true },
      { repo: "org/live", access: true },
    ],
  });
  assert.equal(work.ok, true);
  assert.equal(work.checked, 1);

  const res = await sendHeartbeat({ url: "https://hc-ping.test/secret-uuid", work, fetchImpl });
  assert.equal(res.sent, true);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://hc-ping.test/secret-uuid");
  assert.equal(calls[0].opts.method, "GET");
});

test("unset ping URL skips cleanly without calling fetch", async () => {
  let called = 0;
  const fetchImpl = async () => { called += 1; return { status: 200 }; };
  const work = countSweepWork({ repos: [{ repo: "org/live", access: true }] });
  for (const url of [undefined, "", "   "]) {
    const res = await sendHeartbeat({ url, work, fetchImpl });
    assert.equal(res.sent, false);
    assert.equal(res.skipped, true);
  }
  assert.equal(called, 0);
});

test("response body is cancelled before returning and stalled cancel respects timeout", async () => {
  let cancelled = 0;
  const work = countSweepWork({ repos: [{ repo: "org/live", access: true }] });
  const res1 = await sendHeartbeat({
    url: "https://hc-ping.test/secret-uuid",
    work,
    fetchImpl: async () => ({ status: 200, body: { cancel: async () => { cancelled += 1; } } }),
  });
  assert.equal(res1.sent, true);
  assert.equal(cancelled, 1);

  const started = Date.now();
  const res2 = await sendHeartbeat({
    url: "https://hc-ping.test/secret-uuid",
    work,
    timeoutMs: 30,
    fetchImpl: async () => ({ status: 200, body: { cancel: () => new Promise(() => {}) } }),
  });
  assert.equal(res2.sent, true);
  assert.ok(Date.now() - started < 1000, "does not hang on stalled body cancel");
});

test("network failure does not throw and does not leak the ping URL", async () => {
  const secretUrl = "https://hc-ping.test/do-not-leak-this-token";
  const fetchImpl = async () => { throw new TypeError(`fetch failed for ${secretUrl}`); };
  const work = countSweepWork({ repos: [{ repo: "org/live", access: true }] });
  const res = await sendHeartbeat({ url: secretUrl, work, fetchImpl });
  assert.equal(res.sent, false);
  assert.equal(res.skipped, false);
  assert.doesNotMatch(JSON.stringify(res), /do-not-leak-this-token/);
});

test("CLI: skips and exits 0 when no ping URL is set or zero repos were checked", () => {
  const dir = mkdtempSync(join(tmpdir(), "hc-sweep-"));
  const liveFile = join(dir, "live.json");
  const zeroFile = join(dir, "zero.json");
  writeFileSync(liveFile, JSON.stringify({ repos: [{ repo: "org/live", access: true }] }));
  writeFileSync(zeroFile, JSON.stringify({ repos: [{ repo: "org/nope", access: false }] }));

  const envWithoutUrl = { ...process.env };
  delete envWithoutUrl.HEALTHCHECKS_PING_URL;

  const r1 = spawnSync(process.execPath, [SCRIPT, "--report", liveFile], {
    encoding: "utf8",
    env: envWithoutUrl,
  });
  assert.equal(r1.status, 0, r1.stderr);
  assert.match(r1.stdout, /skipped \(no ping URL configured\)/);

  const r2 = spawnSync(process.execPath, [SCRIPT, "--report", zeroFile], {
    encoding: "utf8",
    env: { ...envWithoutUrl, HEALTHCHECKS_PING_URL: "https://hc-ping.test/secret-token" },
  });
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /skipped \(zero repositories checked\)/);
  assert.doesNotMatch(r2.stdout + r2.stderr, /secret-token/);

  const r3 = spawnSync(process.execPath, [SCRIPT, "--report", join(dir, "missing.json")], {
    encoding: "utf8",
    env: { ...envWithoutUrl, HEALTHCHECKS_PING_URL: "https://hc-ping.test/secret-token" },
  });
  assert.equal(r3.status, 0, r3.stderr);
  assert.match(r3.stdout, /skipped \(zero repositories checked\)/);
  assert.doesNotMatch(r3.stdout + r3.stderr, /secret-token/);
});

test("estate-sweep.yml wires the Healthchecks ping on default-branch success()", () => {
  assert.match(workflow, /secrets\.HEALTHCHECKS_SWEEP_URL/);
  assert.match(workflow, /node scripts\/healthcheck-ping\.mjs --report sweep\.json/);
  assert.match(workflow, /if: \$\{\{ success\(\) && github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch \|\| 'main'\) \}\}/);
  assert.ok(
    workflow.indexOf("scripts/estate-sweep.mjs") < workflow.indexOf("scripts/healthcheck-ping.mjs"),
    "ping runs after the sweep",
  );
});
