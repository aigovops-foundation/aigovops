#!/usr/bin/env node
// Trial: can a small decision model pick a ticket's start rung the way people do?
//
// Reads queue tickets from GitHub (read only), asks a decision model to pick
// `ready:lite`, `ready` or `ready:ultra` for each one using the rules in
// queue/TRIAGE.md, and scores its picks against two references:
//   - Bob's pick: the first start label a person added (bots excluded);
//   - triage's pick: the rung the nightly triage comment suggested.
// It never writes to GitHub. It prints a Markdown report and writes per-ticket
// results to --out.
//
// Backends:
//   --backend rules      keyword rules from TRIAGE.md (no model; a floor to beat)
//   --backend nvidia     NVIDIA's hosted endpoint, key in NVIDIA_API_KEY
//   --backend <url>      a local vLLM or SGLang server, e.g. http://127.0.0.1:8000/v1/systemone
//   --backend print      print the request for the first ticket and stop
//
// Model: NVIDIA Nemotron 3.5 Decision 8B. Request shape from its model card:
// { model, state, questions: { <name>: { type: "choice", instructions, criteria } } }.

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const RUNGS = ["ready:lite", "ready", "ready:ultra"];
const RUNG_SET = new Set(RUNGS);
const NVIDIA_URL = "https://integrate.api.nvidia.com/v1/systemone";
const HOSTED_MODEL = "nvidia/nemotron-3.5-decision-8b";
const LOCAL_MODEL = "nvidia/NVIDIA-Nemotron-3.5-Decision-8B-BF16";
const BODY_LIMIT = 6000;
const IGNORED_LABELS = new Set([...RUNGS, "triaged", "in-progress", "worker:claude", "worker:devin", "merge-lock"]);

export const INSTRUCTIONS = [
  "You route tickets in a small engineering work queue.",
  "Pick the start label a careful maintainer would add to start this ticket.",
  "ready:lite: one repository, a small clear change (copy, docs, config, a one-file fix) with an obvious proof.",
  "ready: the default, an ordinary code change in one repository with a test.",
  "ready:ultra: cross-repository work; auth, payments, security or personal-data handling;",
  "an unknown root cause or a flaky or failing check; an architectural change;",
  "or a ticket whose earlier run escalated or was blocked.",
  "When unsure between two rungs, pick the higher one.",
].join(" ");

export const CRITERIA = {
  "ready:lite": "Small, clear change in one repository: copy, docs, config or a one-file fix with an obvious proof.",
  ready: "Ordinary code change in one repository, with a test.",
  "ready:ultra": "Cross-repo, auth, payments, security, personal data, unknown root cause, failing or flaky check, or architecture.",
};

function isBot(login) {
  return !login || login.endsWith("[bot]");
}

// --- references ------------------------------------------------------------

export function extractReferences(events, comments) {
  const starts = events.filter((e) => e.event === "labeled" && RUNG_SET.has(e.label?.name));
  const byPerson = starts.find((e) => !isBot(e.actor?.login));
  let triage = null;
  for (const c of comments) {
    const m = /Triage\s*[—-]\s*start with `([^`]+)`/.exec(c.body || "");
    if (m && RUNG_SET.has(m[1])) triage = m[1];
  }
  const escalated = comments.some((c) => /Escalating to (normal|ultra)/.test(c.body || ""));
  return {
    bob: byPerson ? byPerson.label.name : null,
    triage,
    final: starts.length ? starts[starts.length - 1].label.name : null,
    escalated,
  };
}

export function buildState(issue, repo) {
  const labels = (issue.labels || []).map((l) => l.name).filter((n) => !IGNORED_LABELS.has(n));
  const body = (issue.body || "").slice(0, BODY_LIMIT);
  return {
    repository: repo,
    number: issue.number,
    title: issue.title,
    filed_by: isBot(issue.user?.login) ? "automation" : "person",
    labels,
    body,
  };
}

export function buildRequest(state, model) {
  const request = {
    state,
    questions: { rung: { type: "choice", instructions: INSTRUCTIONS, criteria: CRITERIA } },
  };
  if (model) request.model = model;
  return request;
}

// --- backends ---------------------------------------------------------------

const ULTRA = /\b(cross[- ]repo|auth|oauth|login|sign[- ]in|payment|stripe|gift|security|secret|token|personal data|privacy|erase|export|retention|gdpr|architect|design the|schedule|circle|mail|calendar|unknown|flaky|fail(s|ing)?\b|red:|dependency update)/i;
const LITE = /\b(docs?|documentation|readme|contributing|copy|typo|wording|label(led|s)?|link|config|one[- ]file|front matter|look like)\b/i;

export function rulesPick(state) {
  const text = `${state.title}\n${state.body}`;
  if (ULTRA.test(state.title) || /\bred:/.test(state.title)) return { choice: "ready:ultra" };
  if (LITE.test(state.title)) return { choice: "ready:lite" };
  if (ULTRA.test(text)) return { choice: "ready:ultra" };
  return { choice: "ready" };
}

export function parseAnswer(json) {
  const a = json?.answers?.rung;
  if (!a) throw new Error(`no answers.rung in response: ${JSON.stringify(json).slice(0, 300)}`);
  const choice = typeof a === "string" ? a : a.choice;
  if (!RUNG_SET.has(choice)) throw new Error(`unexpected choice ${JSON.stringify(choice)}`);
  return {
    choice,
    probabilities: a.probabilities || a.probs || a.scores || null,
    confidence: typeof a.confidence === "number" ? a.confidence : null,
  };
}

async function callModel(url, request, apiKey) {
  const headers = { "content-type": "application/json", accept: "application/json" };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(request), signal: AbortSignal.timeout(90_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  return parseAnswer(JSON.parse(text));
}

// --- scoring ----------------------------------------------------------------

export function score(rows, refKey) {
  const scored = rows.filter((r) => r[refKey] && r.pick);
  const idx = (r) => RUNGS.indexOf(r);
  const matrix = Object.fromEntries(RUNGS.map((g) => [g, Object.fromEntries(RUNGS.map((p) => [p, 0]))]));
  let right = 0, under = 0, over = 0;
  for (const r of scored) {
    matrix[r[refKey]][r.pick] += 1;
    const d = idx(r.pick) - idx(r[refKey]);
    if (d === 0) right += 1; else if (d < 0) under += 1; else over += 1;
  }
  return { n: scored.length, right, under, over, matrix };
}

function pct(a, b) {
  return b ? `${Math.round((100 * a) / b)}%` : "n/a";
}

export function report(rows, meta) {
  const lines = [`# Triage trial: ${meta.backend}`, "", `Repository: ${meta.repo}. Tickets: ${rows.length}. Errors: ${rows.filter((r) => r.error).length}.`];
  if (meta.ms.length) {
    const sorted = [...meta.ms].sort((a, b) => a - b);
    lines.push(`Time per ticket: median ${sorted[Math.floor(sorted.length / 2)]} ms, slowest ${sorted.at(-1)} ms.`);
  }
  lines.push("", "| Compared with | Tickets | Same rung | Too low (would escalate) | Too high (costs more) |", "|---|---|---|---|---|");
  for (const [key, name] of [["bob", "Bob's pick"], ["triage", "Nightly triage"], ["final", "Rung it finished on"]]) {
    const s = score(rows, key);
    lines.push(`| ${name} | ${s.n} | ${s.right} (${pct(s.right, s.n)}) | ${s.under} | ${s.over} |`);
  }
  const both = rows.filter((r) => r.bob && r.triage);
  if (both.length) {
    const agree = both.filter((r) => r.bob === r.triage).length;
    lines.push("", `Triage and Bob both picked on ${both.length} tickets and agreed on ${agree}.`);
  }
  lines.push("", "| # | Title | Pick | Bob | Triage | Final |", "|---|---|---|---|---|---|");
  for (const r of rows) {
    const mark = (ref) => (ref ? (ref === r.pick ? `${ref} ✓` : ref) : "–");
    lines.push(`| ${r.number} | ${r.title.replace(/\|/g, "/").slice(0, 60)} | ${r.pick || `error: ${r.error}`} | ${mark(r.bob)} | ${mark(r.triage)} | ${mark(r.final)} |`);
  }
  return lines.join("\n") + "\n";
}

// --- GitHub (read only) -----------------------------------------------------

function gh(path) {
  return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
}

export function collect(repo, fetcher = gh) {
  const issues = [];
  for (let page = 1; page < 20; page += 1) {
    const batch = fetcher(`repos/${repo}/issues?state=all&per_page=100&page=${page}`);
    issues.push(...batch);
    if (batch.length < 100) break;
  }
  const tickets = [];
  for (const issue of issues) {
    if (issue.pull_request) continue;
    const events = fetcher(`repos/${repo}/issues/${issue.number}/events?per_page=100`);
    const comments = fetcher(`repos/${repo}/issues/${issue.number}/comments?per_page=100`);
    const refs = extractReferences(events, comments);
    const names = (issue.labels || []).map((l) => l.name);
    if (!names.includes("queue") && !refs.bob && !refs.triage) continue;
    tickets.push({ issue, refs });
  }
  return tickets.sort((a, b) => a.issue.number - b.issue.number);
}

// --- main -------------------------------------------------------------------

function parseArgs(argv) {
  const args = { repo: "aigovops-foundation/aigovops", backend: "rules", out: "triage-trial-out" };
  for (let i = 0; i < argv.length; i += 1) {
    const [k, v] = [argv[i], argv[i + 1]];
    if (k === "--repo") { args.repo = v; i += 1; }
    else if (k === "--backend") { args.backend = v; i += 1; }
    else if (k === "--out") { args.out = v; i += 1; }
    else if (k === "--limit") { args.limit = Number(v); i += 1; }
    else throw new Error(`unknown argument ${k}`);
  }
  return args;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  let tickets = collect(args.repo);
  if (args.limit) tickets = tickets.slice(0, args.limit);
  const hosted = args.backend === "nvidia";
  const url = hosted ? NVIDIA_URL : args.backend;
  const apiKey = hosted ? process.env.NVIDIA_API_KEY : process.env.DECISION_API_KEY;
  if (hosted && !apiKey) throw new Error("set NVIDIA_API_KEY for --backend nvidia");

  const rows = [];
  const ms = [];
  for (const { issue, refs } of tickets) {
    const state = buildState(issue, args.repo);
    const row = { number: issue.number, title: issue.title, ...refs, pick: null };
    if (args.backend === "print") {
      console.log(JSON.stringify(buildRequest(state, LOCAL_MODEL), null, 2));
      return;
    }
    const t0 = Date.now();
    try {
      const answer = args.backend === "rules"
        ? rulesPick(state)
        : await callModel(url, buildRequest(state, hosted ? HOSTED_MODEL : LOCAL_MODEL), apiKey);
      Object.assign(row, { pick: answer.choice, probabilities: answer.probabilities ?? null, confidence: answer.confidence ?? null });
      if (args.backend !== "rules") ms.push(Date.now() - t0);
    } catch (err) {
      row.error = String(err.message || err).slice(0, 200);
    }
    rows.push(row);
  }
  const md = report(rows, { backend: args.backend, repo: args.repo, ms });
  mkdirSync(args.out, { recursive: true });
  writeFileSync(join(args.out, "results.json"), JSON.stringify(rows, null, 2));
  writeFileSync(join(args.out, "report.md"), md);
  process.stdout.write(md);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((err) => { console.error(err.message || err); process.exit(1); });
}
